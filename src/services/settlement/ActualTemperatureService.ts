// ============================================================
// Actual Temperature Service
// Fetches real observed temperatures for settlement verification
// Uses Open-Meteo API (free, no API key required)
// Uses Node.js native https module for maximum compatibility
// ============================================================

import logger from '../../utils/logger';
import { CITIES } from '../../config/cities';
import https from 'https';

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
const FAILURE_CACHE_MS = 5 * 60 * 1000; // Cache failures for 5 min

/**
 * Make an HTTPS GET request using Node.js native https module.
 * Returns parsed JSON or null on failure.
 */
function httpsGet(url: string, timeoutMs = 15000): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        // Consume response to free up memory
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        try {
          const body = Buffer.concat(chunks).toString('utf-8');
          resolve(JSON.parse(body));
        } catch (e) {
          reject(new Error(`JSON parse error: ${(e as Error).message}`));
        }
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Request timeout after ${timeoutMs}ms`));
    });
  });
}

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
  const cacheKey = `${cityName}:${targetDate}`;

  // Check cache first
  const cached = actualTempCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    if (cached.result) {
      logger.info('[actual-temp][cache-hit] Returning cached actual temperature', {
        city: cityName, targetDate, temp: cached.result.temp, source: cached.result.source,
      });
    }
    return cached.result;
  }

  const city = CITIES[cityName];
  if (!city) {
    logger.warn('[actual-temp][miss] City not found in CITIES config', { cityName });
    return null;
  }

  // Calculate how many days ago this date was
  const targetMs = new Date(targetDate + 'T12:00:00Z').getTime();
  const nowMs = Date.now();
  const daysAgo = Math.ceil((nowMs - targetMs) / (24 * 60 * 60 * 1000));

  logger.info('[actual-temp][calc] Date calculation', {
    city: cityName, targetDate, daysAgo, nowUtc: new Date().toISOString(),
  });

  // Open-Meteo supports past_days up to 92 days
  if (daysAgo < 0 || daysAgo > 92) {
    logger.warn('[actual-temp][skip] Date out of range for Open-Meteo', {
      city: cityName, targetDate, daysAgo,
    });
    return null;
  }

  // For same-day data, check if enough time has passed for observations.
  // Settlement happens at noon UTC. By that time, Asian/European cities
  // already have their daily max, and Open-Meteo returns partial observations.
  // We allow same-day fetches from 10:00 UTC onwards (enough for most cities).
  if (daysAgo === 0) {
    const utcHour = new Date().getUTCHours();
    if (utcHour < 10) {
      logger.info('[actual-temp][skip] Too early for same-day data', {
        city: cityName, targetDate, utcHour,
      });
      return null;
    }
    logger.info('[actual-temp][same-day] Using partial observation for same-day settlement', {
      city: cityName, targetDate, utcHour,
    });
  }

  try {
    const tempUnit = city.unit === 'F' ? 'fahrenheit' : 'celsius';
    const pastDays = Math.max(1, daysAgo + 1); // Need at least 1 past day
    // forecast_days=1 includes today's date in the response.
    // With forecast_days=0, same-day settlements fail because today is excluded.
    // At noon UTC, Open-Meteo returns the current partial observation for today.
    const forecastDays = daysAgo <= 1 ? 1 : 0;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&daily=temperature_2m_max&past_days=${pastDays}&forecast_days=${forecastDays}&temperature_unit=${tempUnit}&timezone=UTC`;

    logger.info('[actual-temp][fetch] Requesting Open-Meteo', {
      city: cityName, targetDate, pastDays, tempUnit, url: url.slice(0, 120),
    });

    const data = await httpsGet(url);

    if (!data?.daily?.time || !data?.daily?.temperature_2m_max) {
      logger.warn('[actual-temp][error] Unexpected API response format', {
        city: cityName, targetDate, hasDaily: !!data?.daily,
        hasTime: !!data?.daily?.time, hasTemp: !!data?.daily?.temperature_2m_max,
      });
      actualTempCache.set(cacheKey, { result: null, cachedAt: Date.now() - CACHE_TTL_MS + FAILURE_CACHE_MS });
      return null;
    }

    // Find the target date in the response
    const dateIndex = data.daily.time.indexOf(targetDate);
    if (dateIndex === -1) {
      logger.warn('[actual-temp][error] Target date not in response', {
        city: cityName, targetDate, availableDates: data.daily.time.join(','),
      });
      actualTempCache.set(cacheKey, { result: null, cachedAt: Date.now() - CACHE_TTL_MS + FAILURE_CACHE_MS });
      return null;
    }

    const rawTemp = data.daily.temperature_2m_max[dateIndex];
    if (rawTemp === null || rawTemp === undefined) {
      logger.warn('[actual-temp][error] Null temperature for target date', {
        city: cityName, targetDate, dateIndex, allTemps: JSON.stringify(data.daily.temperature_2m_max),
      });
      actualTempCache.set(cacheKey, { result: null, cachedAt: Date.now() - CACHE_TTL_MS + FAILURE_CACHE_MS });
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

    logger.info('[actual-temp][success] Fetched actual temperature', {
      city: cityName, targetDate, temp, rawTemp: rawTemp.toFixed(1),
      unit: city.unit, source: 'open-meteo',
    });

    return result;
  } catch (error) {
    const errMsg = (error as Error).message;
    logger.error('[actual-temp][error] Failed to fetch actual temperature', {
      city: cityName, targetDate, error: errMsg, daysAgo,
    });
    // Cache the failure briefly to avoid hammering the API
    actualTempCache.set(cacheKey, { result: null, cachedAt: Date.now() - CACHE_TTL_MS + FAILURE_CACHE_MS });
    return null;
  }
}

/**
 * Clear the actual temperature cache (for testing)
 */
export function clearActualTempCache(): void {
  actualTempCache.clear();
}
