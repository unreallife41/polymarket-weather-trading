// ============================================================
// NWS API Integration for US Cities
// ============================================================

import logger from '../../utils/logger';
import { CityConfig, ForecastResult } from '../../types';
import { config } from '../../config';

interface GridpointMeta {
  office: string;
  gridX: number;
  gridY: number;
}

interface NWSPeriod {
  number: number;
  name: string;
  startTime: string;
  endTime: string;
  isDaytime: boolean;
  temperature: number;
  temperatureUnit: string;
  shortForecast: string;
}

interface NWSForecastResponse {
  properties: {
    periods: NWSPeriod[];
  };
}

interface NWSPointsResponse {
  properties: {
    forecast: string;
    gridId: string;
    gridX: number;
    gridY: number;
  };
}

// Cache gridpoint metadata per city to avoid redundant /points calls
const gridpointCache = new Map<string, GridpointMeta>();

/**
 * Fetch weather forecast from NWS API for a given US city.
 * Two-step process:
 * 1. GET /points/{lat},{lon} to get forecast URL and grid metadata
 * 2. GET the forecast URL to retrieve period forecasts
 *
 * Returns the daytime high temperature for the target date.
 */
export async function fetchForecast(
  city: CityConfig,
  targetDate: string
): Promise<ForecastResult | null> {
  try {
    // Step 1: Get gridpoint metadata (cached)
    let gridMeta = gridpointCache.get(city.name);
    if (!gridMeta) {
      const pointsUrl = `${config.nwsApiUrl}/points/${city.lat.toFixed(4)},${city.lon.toFixed(4)}`;
      const t0 = Date.now();
      const pointsRes = await fetch(pointsUrl, {
        headers: {
          'User-Agent': 'polymarket-weather-trading (contact@example.com)',
          'Accept': 'application/geo+json',
        },
      });
      const pointsMs = Date.now() - t0;

      if (!pointsRes.ok) {
        logger.warn('[nws][error] Gridpoint lookup failed', {
          city: city.name, status: pointsRes.status, latencyMs: pointsMs,
          lat: city.lat.toFixed(4), lon: city.lon.toFixed(4),
        });
        return null;
      }

      const pointsData = await pointsRes.json() as NWSPointsResponse;
      gridMeta = {
        office: pointsData.properties.gridId,
        gridX: pointsData.properties.gridX,
        gridY: pointsData.properties.gridY,
      };
      gridpointCache.set(city.name, gridMeta);
      logger.debug('[nws][gridpoint] Resolved and cached', {
        city: city.name, office: gridMeta.office,
        gridX: gridMeta.gridX, gridY: gridMeta.gridY, latencyMs: pointsMs,
      });
    } else {
      logger.debug('[nws][gridpoint] Cache hit', { city: city.name, office: gridMeta.office });
    }

    // Step 2: Fetch forecast using grid metadata
    const forecastUrl = `${config.nwsApiUrl}/gridpoints/${gridMeta.office}/${gridMeta.gridX},${gridMeta.gridY}/forecast`;
    const t1 = Date.now();
    const forecastRes = await fetch(forecastUrl, {
      headers: {
        'User-Agent': 'polymarket-weather-trading (contact@example.com)',
        'Accept': 'application/geo+json',
      },
    });
    const forecastMs = Date.now() - t1;

    if (!forecastRes.ok) {
      logger.warn('[nws][error] Forecast fetch failed', {
        city: city.name, status: forecastRes.status, latencyMs: forecastMs,
        office: gridMeta.office, gridX: gridMeta.gridX, gridY: gridMeta.gridY,
      });
      return null;
    }

    const forecastData = await forecastRes.json() as NWSForecastResponse;
    const periods = forecastData.properties.periods;

    // Parse target date and find daytime high
    const targetDateObj = new Date(targetDate + 'T12:00:00Z');
    let maxTemp: number | null = null;
    let matchedPeriodName: string | null = null;

    for (const period of periods) {
      const periodStart = new Date(period.startTime);
      const periodDate = periodStart.toISOString().split('T')[0];

      if (periodDate === targetDate && period.isDaytime) {
        maxTemp = period.temperature;
        matchedPeriodName = period.name;
        break;
      }
    }

    if (maxTemp === null) {
      const availableDates = [...new Set(periods.map(p => new Date(p.startTime).toISOString().split('T')[0]))];
      logger.warn('[nws][miss] No daytime period found for target date', {
        city: city.name, targetDate, totalPeriods: periods.length,
        availableDates: availableDates.join(', '),
      });
      return null;
    }

    logger.info('[nws][fetch] Forecast retrieved', {
      city: city.name, targetDate, maxTemp, unit: 'F',
      periodName: matchedPeriodName, totalPeriods: periods.length,
      office: gridMeta.office, latencyMs: forecastMs,
    });

    const result: ForecastResult = {
      city: city.name,
      source: 'nws',
      forecastMax: maxTemp,
      sigma: 0, // Will be set by ForecastRouter based on hoursBeforeSettlement
      unit: 'F',
      targetDate,
      fetchedAt: new Date().toISOString(),
      hoursBeforeSettlement: 0, // Will be calculated by ForecastRouter
    };

    return result;
  } catch (error) {
    logger.warn('[nws][error] Exception during forecast fetch', { city: city.name, targetDate, error: (error as Error).message });
    return null;
  }
}
