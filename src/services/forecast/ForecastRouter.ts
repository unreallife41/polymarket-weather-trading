// ============================================================
// Forecast Router - Routes requests to appropriate weather API
// ============================================================

import logger from '../../utils/logger';
import { ForecastResult } from '../../types';
import { CITIES } from '../../config/cities';
import { config, getSigma } from '../../config';
import { insertForecastHistory } from '../../database';
import * as NWSService from './NWSService';
import * as OpenWeatherService from './OpenWeatherService';

interface CachedForecast {
  forecast: ForecastResult;
  cachedAt: number;
}

// In-memory forecast cache
const forecastCache = new Map<string, CachedForecast>();

/**
 * Get weather forecast for a city on a target date.
 * Routes to appropriate service based on city config.
 * Implements caching and fallback logic.
 *
 * @param cityName - City name (must match CITIES config)
 * @param targetDate - Target date in YYYY-MM-DD format
 * @returns ForecastResult or null if unable to fetch
 */
export async function getForecast(
  cityName: string,
  targetDate: string
): Promise<ForecastResult | null> {
  // Check cache first
  const cacheKey = `${cityName}:${targetDate}`;
  const cached = forecastCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < config.forecastRefreshMs) {
    logger.debug('[forecast][cache] Cache hit', { city: cityName, targetDate, ageMs: Date.now() - cached.cachedAt });
    return cached.forecast;
  }

  // Get city config
  const city = CITIES[cityName];
  if (!city) {
    logger.warn('[ForecastRouter] City not found', { city: cityName });
    return null;
  }

  let forecast: ForecastResult | null = null;

  // Route based on primary source
  if (city.primarySource === 'nws') {
    // Try NWS first
    forecast = await NWSService.fetchForecast(city, targetDate);

    // Fallback to OpenWeather if NWS fails
    if (!forecast) {
      logger.info('[ForecastRouter] NWS failed, trying OpenWeather fallback', { city: cityName });
      forecast = await OpenWeatherService.fetchForecast(
        city,
        targetDate,
        config.weather.openweatherApiKey
      );
    }
  } else if (city.primarySource === 'openweather') {
    // Use OpenWeather directly
    forecast = await OpenWeatherService.fetchForecast(
      city,
      targetDate,
      config.weather.openweatherApiKey
    );
  } else {
    logger.warn('[ForecastRouter] Unsupported primary source', { source: city.primarySource });
    return null;
  }

  if (!forecast) {
    logger.debug('[forecast][miss] No forecast available', { city: cityName, source: city.primarySource });
    return null;
  }

  // Calculate hours before settlement
  // Settlement is at noon UTC on endDate (which is typically targetDate)
  const settlementTime = new Date(targetDate + 'T12:00:00Z').getTime();
  const now = Date.now();
  const hoursBeforeSettlement = Math.max(0, (settlementTime - now) / (1000 * 60 * 60));

  // Set sigma based on forecast horizon
  const sigma = getSigma(city.unit, hoursBeforeSettlement);

  // Update forecast with calculated values
  forecast.hoursBeforeSettlement = hoursBeforeSettlement;
  forecast.sigma = sigma;

  // Cache the result
  forecastCache.set(cacheKey, {
    forecast,
    cachedAt: Date.now(),
  });

  // Record forecast history for calibration data accumulation
  try {
    insertForecastHistory({
      city: cityName,
      targetDate,
      source: forecast.source,
      forecastMax: forecast.forecastMax,
      forecastMin: forecast.forecastMin,
      forecastTime: new Date().toISOString(),
      hoursBeforeSettlement,
    });
  } catch (histErr) {
    // Don't fail the forecast if history recording fails (e.g. duplicate key)
    logger.debug('[forecast][history] Failed to record forecast history', {
      city: cityName, error: (histErr as Error).message,
    });
  }

  logger.info('[forecast][fetch] Forecast acquired', {
    city: cityName, targetDate, source: forecast.source,
    forecastMax: forecast.forecastMax.toFixed(1), unit: city.unit,
    sigma: sigma.toFixed(2), hoursToSettlement: hoursBeforeSettlement.toFixed(1),
    cacheSize: forecastCache.size,
  });

  return forecast;
}

/**
 * Clear the forecast cache.
 * Useful for testing or forcing fresh fetches.
 */
export function clearCache(): void {
  forecastCache.clear();
}

/**
 * Get cache statistics.
 */
export function getCacheStats(): { size: number; keys: string[] } {
  return {
    size: forecastCache.size,
    keys: Array.from(forecastCache.keys()),
  };
}
