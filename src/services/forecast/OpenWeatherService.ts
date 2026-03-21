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
export async function fetchForecast(
  city: CityConfig,
  targetDate: string,
  apiKey: string
): Promise<ForecastResult | null> {
  if (!apiKey) {
    logger.warn('[OpenWeather] API key not configured');
    return null;
  }

  try {
    // Choose units based on city config
    const units = city.unit === 'F' ? 'imperial' : 'metric';

    const url = `${config.openweatherApiUrl}/data/2.5/forecast?lat=${city.lat}&lon=${city.lon}&appid=${apiKey}&units=${units}`;

    const response = await fetch(url);

    if (!response.ok) {
      logger.warn('[OpenWeather] API request failed', { city: city.name, status: response.status });
      return null;
    }

    const data = await response.json() as OWMForecastResponse;

    // Filter periods for target date and find max temperature
    let maxTemp: number | null = null;

    for (const item of data.list) {
      // dt_txt format: "2026-03-21 12:00:00"
      const itemDate = item.dt_txt.split(' ')[0];

      if (itemDate === targetDate) {
        const temp = item.main.temp;
        if (maxTemp === null || temp > maxTemp) {
          maxTemp = temp;
        }
      }
    }

    if (maxTemp === null) {
      logger.warn('[OpenWeather] No forecast data found', { city: city.name, targetDate });
      return null;
    }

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
    logger.warn('[OpenWeather] Error fetching forecast', { city: city.name, error: (error as Error).message });
    return null;
  }
}
