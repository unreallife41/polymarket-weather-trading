// ============================================================
// OpenWeather API Integration for International Cities
// ============================================================

import logger from '../../utils/logger';
import { CityConfig, ForecastResult } from '../../types';
import { config } from '../../config';

interface OWMForecastItem {
  dt: number;
  dt_txt: string;
  main: {
    temp: number;
    temp_min: number;
    temp_max: number;
  };
}

interface OWMForecastResponse {
  list: OWMForecastItem[];
}

/**
 * Fetch weather forecast from OpenWeather API.
 * Uses 5-day/3-hour forecast endpoint.
 *
 * Finds the maximum temperature across all 3-hour periods on the target date.
 */
let apiKeyWarnedOnce = false;

export async function fetchForecast(
  city: CityConfig,
  targetDate: string,
  apiKey: string
): Promise<ForecastResult | null> {
  if (!apiKey) {
    if (!apiKeyWarnedOnce) {
      logger.warn('[owm][config] API key not configured - international city forecasts unavailable');
      apiKeyWarnedOnce = true;
    }
    return null;
  }

  try {
    // Choose units based on city config
    const units = city.unit === 'F' ? 'imperial' : 'metric';

    const url = `${config.openweatherApiUrl}/data/2.5/forecast?lat=${city.lat}&lon=${city.lon}&appid=${apiKey}&units=${units}`;

    const t0 = Date.now();
    const response = await fetch(url);
    const latencyMs = Date.now() - t0;

    if (!response.ok) {
      logger.warn('[owm][error] API request failed', {
        city: city.name, status: response.status, latencyMs, units,
      });
      return null;
    }

    const data = await response.json() as OWMForecastResponse;

    // Filter periods for target date and find max temperature
    let maxTemp: number | null = null;
    let matchCount = 0;
    let allTemps: number[] = [];

    for (const item of data.list) {
      // dt_txt format: "2026-03-21 12:00:00"
      const itemDate = item.dt_txt.split(' ')[0];

      if (itemDate === targetDate) {
        matchCount++;
        const temp = item.main.temp;
        allTemps.push(temp);
        if (maxTemp === null || temp > maxTemp) {
          maxTemp = temp;
        }
      }
    }

    if (maxTemp === null) {
      const availableDates = [...new Set(data.list.map(i => i.dt_txt.split(' ')[0]))];
      logger.warn('[owm][miss] No forecast data for target date', {
        city: city.name, targetDate, totalPeriods: data.list.length,
        availableDates: availableDates.join(', '),
      });
      return null;
    }

    const minTemp = Math.min(...allTemps);
    logger.info('[owm][fetch] Forecast retrieved', {
      city: city.name, targetDate, maxTemp: maxTemp.toFixed(1), unit: city.unit,
      minTemp: minTemp.toFixed(1), matchingPeriods: matchCount,
      totalPeriods: data.list.length, latencyMs,
    });

    const result: ForecastResult = {
      city: city.name,
      source: 'openweather',
      forecastMax: maxTemp,
      sigma: 0, // Will be set by ForecastRouter
      unit: city.unit,
      targetDate,
      fetchedAt: new Date().toISOString(),
      hoursBeforeSettlement: 0, // Will be calculated by ForecastRouter
    };

    return result;
  } catch (error) {
    logger.warn('[owm][error] Exception during forecast fetch', {
      city: city.name, targetDate, error: (error as Error).message,
    });
    return null;
  }
}
