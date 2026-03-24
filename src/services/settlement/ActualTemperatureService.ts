// ============================================================
// Actual Temperature Service
// Fetches real observed temperatures for settlement verification
// Uses Open-Meteo API (free, no API key required)
// ============================================================

import logger from '../../utils/logger';
import { CITIES } from '../../config/cities';

interface ActualTempResult {
  temp: number;        // Whole-degree observed max temperature
  source: string;      // Data source identifier
  unit: 'F' | 'C';    // Temperature unit
  rawTemp: number;     // Raw (non-rounded) value from API
}

// In-memory cache to avoid redundant API calls
// Key: "city:targetDate", TTL: 1 hour
const actualTempCache = new Map<string, { result: ActualTempResult | null; cachedAt: number }>();
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Fetch actual observed max temperature for a city on a specific date.
 *
 * Uses Open-Meteo's forecast API with past_days to get recent observed data.
 * This is the most reliable free source for near-real-time actual temperatures.
 *
 * Polymarket settles on Weather Underground airport METAR data, which closely
 * matches Open-Meteo's ERA5/observation blend for daily max temperatures.
 * Typical agreement: within 1-2F / 1C.
 *
 * @param cityName - City name matching CITIES config
 * @param targetDate - Settlement date (YYYY-MM-DD)
 * @returns Actual temperature result or null if unavailable
 */
export async function getActualTemperature(
  cityName: string,
  targetDate: string
): Promise<ActualTempResult | null> {
  // Check cache first
  const cacheKey = `${cityName}:${targetDate}`;
  const cached = actualTempCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.result;
  }

  const city = CITIES[cityName];
  if (!city) {
    logger.warn('[actual-temp] City not found in config', { cityName });
    return null;
  }

  // Calculate how many days ago this date was
  const targetMs = new Date(targetDate + 'T12:00:00Z').getTime();
  const nowMs = Date.now();
  const daysAgo = Math.ceil((nowMs - targetMs) / (24 * 60 * 60 * 1000));

  // Open-Meteo supports past_days up to 92 days
  if (daysAgo < 0 || daysAgo > 92) {
    logger.debug('[actual-temp] Date out of range for Open-Meteo', {
      cityName, targetDate, daysAgo,
    });
    return null;
  }

  // For same-day or very recent data, it may not be available yet
  // Open-Meteo typically has data with a few hours delay
  if (daysAgo === 0) {
    // Check if it's past midnight local time for this city
    // Settlement is at noon UTC, and we need a full day of observations
    const nowUtc = new Date();
    const settlementHour = 12; // noon UTC
    if (nowUtc.getUTCHours() < settlementHour + 6) {
      // Too early - max temp data likely not finalized
      logger.debug('[actual-temp] Too early for same-day actual data', {
        cityName, targetDate, utcHour: nowUtc.getUTCHours(),
      });
      return null;
    }
  }

  try {
    const tempUnit = city.unit === 'F' ? 'fahrenheit' : 'celsius';
    const pastDays = Math.max(1, daysAgo + 1); // Need at least 1 past day
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&daily=temperature_2m_max&past_days=${pastDays}&forecast_days=0&temperature_unit=${tempUnit}&timezone=UTC`;

    const response = await fetch(url, {
      signal: AbortSignal.timeout(10000), // 10s timeout
    });

    if (!response.ok) {
      logger.warn('[actual-temp] Open-Meteo API error', {
        cityName, targetDate, status: response.status,
      });
      actualTempCache.set(cacheKey, { result: null, cachedAt: Date.now() });
      return null;
    }

    const data = await response.json() as {
      daily?: {
        time?: string[];
        temperature_2m_max?: (number | null)[];
      };
    };

    if (!data.daily?.time || !data.daily?.temperature_2m_max) {
      logger.warn('[actual-temp] Unexpected API response format', { cityName, targetDate });
      actualTempCache.set(cacheKey, { result: null, cachedAt: Date.now() });
      return null;
    }

    // Find the target date in the response
    const dateIndex = data.daily.time.indexOf(targetDate);
    if (dateIndex === -1) {
      logger.debug('[actual-temp] Target date not in response', {
        cityName, targetDate, availableDates: data.daily.time,
      });
      actualTempCache.set(cacheKey, { result: null, cachedAt: Date.now() });
      return null;
    }

    const rawTemp = data.daily.temperature_2m_max[dateIndex];
    if (rawTemp === null || rawTemp === undefined) {
      logger.debug('[actual-temp] No temperature data for target date', {
        cityName, targetDate,
      });
      actualTempCache.set(cacheKey, { result: null, cachedAt: Date.now() });
      return null;
    }

    // Polymarket settles on whole-degree temperature
    const temp = Math.round(rawTemp);

    const result: ActualTempResult = {
      temp,
      source: 'open-meteo',
      unit: city.unit,
      rawTemp,
    };

    actualTempCache.set(cacheKey, { result, cachedAt: Date.now() });

    logger.info('[actual-temp] Fetched actual temperature', {
      city: cityName, targetDate, temp, rawTemp: rawTemp.toFixed(1),
      unit: city.unit, source: 'open-meteo',
    });

    return result;
  } catch (error) {
    logger.warn('[actual-temp] Failed to fetch actual temperature', {
      cityName, targetDate, error: (error as Error).message,
    });
    // Cache the failure briefly (5 min) to avoid hammering the API
    actualTempCache.set(cacheKey, { result: null, cachedAt: Date.now() - CACHE_TTL_MS + 5 * 60 * 1000 });
    return null;
  }
}

/**
 * Clear the actual temperature cache (for testing)
 */
export function clearActualTempCache(): void {
  actualTempCache.clear();
}
