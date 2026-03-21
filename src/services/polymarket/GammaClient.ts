// ============================================================
// Polymarket Gamma API Client - Market Discovery
// ============================================================

import logger from '../../utils/logger';
import { WeatherEvent, WeatherMarket, TemperatureBucket, TempUnit } from '../../types';
import { config } from '../../config';
import { getCityFromSlug } from '../../config/cities';

interface GammaEvent {
  id: string;
  slug: string;
  title: string;
  description: string;
  markets: GammaMarket[];
  volume?: number;
  liquidity?: number;
  active?: boolean;
  closed?: boolean;
  endDate?: string;
}

interface GammaMarket {
  id: string;
  conditionId: string;
  slug: string;
  question: string;
  outcomePrices: string; // JSON string: ["0.565","0.435"]
  clobTokenIds: string;   // JSON string: ["123","456"]
  volume?: number;
  liquidity?: number;
  active?: boolean;
  endDate?: string;
}

/**
 * Discover all active weather events from Gamma API.
 * Filters for events matching the pattern "highest-temperature-in-*".
 */
export async function discoverWeatherEvents(): Promise<WeatherEvent[]> {
  try {
    const url = `${config.gammaApiUrl}/events?active=true&closed=false&limit=200`;
    const response = await fetch(url);

    if (!response.ok) {
      logger.error('[Gamma] API request failed', { status: response.status });
      return [];
    }

    const events = await response.json() as GammaEvent[];

    // Filter and parse weather events
    const weatherEvents: WeatherEvent[] = [];

    for (const event of events) {
      if (!event.slug.startsWith('highest-temperature-in-')) continue;

      const parsedEvent = parseEventSlug(event.slug);
      if (!parsedEvent) continue;

      const { city: citySlug, date: targetDate } = parsedEvent;
      const cityConfig = getCityFromSlug(citySlug);
      if (!cityConfig) {
        logger.warn('[Gamma] City not configured', { citySlug, eventSlug: event.slug });
        continue;
      }

      // Parse all markets for this event
      const markets: WeatherMarket[] = [];
      let totalVolume = 0;
      let totalLiquidity = 0;

      for (const market of event.markets) {
        const bucket = parseMarketSlug(market.slug, citySlug);
        if (!bucket) {
          logger.warn('[Gamma] Failed to parse market slug', { slug: market.slug });
          continue;
        }

        // Parse outcome prices
        let outcomePrices: number[] = [];
        try {
          const pricesArray = JSON.parse(market.outcomePrices);
          outcomePrices = pricesArray.map((p: string) => parseFloat(p));
        } catch (err) {
          logger.warn('[Gamma] Failed to parse outcome prices', { slug: market.slug });
          continue;
        }

        // Parse token IDs
        let tokenIds: string[] = [];
        try {
          tokenIds = JSON.parse(market.clobTokenIds);
        } catch (err) {
          logger.warn('[Gamma] Failed to parse token IDs', { slug: market.slug });
          continue;
        }

        const weatherMarket: WeatherMarket = {
          marketId: market.id,
          conditionId: market.conditionId,
          yesTokenId: tokenIds[0] || '',
          noTokenId: tokenIds[1] || '',
          slug: market.slug,
          question: market.question,
          city: cityConfig.name,
          targetDate,
          bucket,
          yesPrice: outcomePrices[0] || 0.5,
          noPrice: outcomePrices[1] || 0.5,
          volume: market.volume || 0,
          liquidity: market.liquidity || 0,
          endDate: market.endDate || event.endDate || '',
          active: market.active !== false,
          description: event.description,
        };

        markets.push(weatherMarket);
        totalVolume += weatherMarket.volume;
        totalLiquidity += weatherMarket.liquidity;
      }

      if (markets.length === 0) continue;

      const weatherEvent: WeatherEvent = {
        eventId: event.id,
        slug: event.slug,
        title: event.title,
        city: cityConfig.name,
        targetDate,
        unit: cityConfig.unit,
        markets,
        totalVolume,
        totalLiquidity,
      };

      weatherEvents.push(weatherEvent);
    }

    logger.info('[Gamma] Discovered weather events', { count: weatherEvents.length });
    return weatherEvents;
  } catch (error) {
    logger.error('[Gamma] Error discovering weather events', { error: (error as Error).message });
    return [];
  }
}

/**
 * Parse event slug to extract city and date.
 * Format: highest-temperature-in-{city}-on-{month}-{day}-{year}
 *
 * Example: highest-temperature-in-nyc-on-march-22-2026 → { city: "nyc", date: "2026-03-22" }
 */
export function parseEventSlug(slug: string): { city: string; date: string } | null {
  const pattern = /^highest-temperature-in-(.+)-on-([a-z]+)-(\d+)-(\d{4})$/;
  const match = slug.match(pattern);

  if (!match) return null;

  const [, citySlug, monthStr, dayStr, yearStr] = match;

  // Parse month name to number
  const monthMap: Record<string, string> = {
    january: '01', february: '02', march: '03', april: '04',
    may: '05', june: '06', july: '07', august: '08',
    september: '09', october: '10', november: '11', december: '12',
  };

  const month = monthMap[monthStr.toLowerCase()];
  if (!month) return null;

  const day = dayStr.padStart(2, '0');
  const date = `${yearStr}-${month}-${day}`;

  return { city: citySlug, date };
}

/**
 * Parse market slug to extract temperature bucket.
 * Assumes slug format: {event-slug}-{bucket-suffix}
 *
 * Bucket suffix patterns:
 * - {N}c → single °C (e.g. "13c" → 13°C)
 * - {N}corbelow → ≤N°C (e.g. "4corbelow" → ≤4°C)
 * - {N}corhigher → ≥N°C (e.g. "14corhigher" → ≥14°C)
 * - {N}-{M}f → N-M°F range (e.g. "56-57f" → 56-57°F)
 * - {N}forbelow → ≤N°F (e.g. "53forbelow" → ≤53°F)
 * - {N}forhigher → ≥N°F (e.g. "58forhigher" → ≥58°F)
 */
export function parseMarketSlug(slug: string, eventCity: string): TemperatureBucket | null {
  // Extract the bucket suffix after the event portion
  // Event slug: highest-temperature-in-{city}-on-{month}-{day}-{year}
  // Market slug: {event-slug}-{bucket}
  const eventPrefix = `highest-temperature-in-${eventCity}-on-`;
  const bucketPart = slug.split(eventPrefix)[1]?.split('-').slice(3).join('-');

  if (!bucketPart) return null;

  // Pattern: {N}c (single Celsius)
  let match = bucketPart.match(/^(\d+)c$/);
  if (match) {
    const temp = parseInt(match[1], 10);
    return {
      type: 'single',
      low: temp,
      high: temp,
      unit: 'C',
      label: `${temp}°C`,
    };
  }

  // Pattern: {N}corbelow
  match = bucketPart.match(/^(\d+)corbelow$/);
  if (match) {
    const temp = parseInt(match[1], 10);
    return {
      type: 'lower_bound',
      low: -Infinity,
      high: temp,
      unit: 'C',
      label: `${temp}°C or below`,
    };
  }

  // Pattern: {N}corhigher
  match = bucketPart.match(/^(\d+)corhigher$/);
  if (match) {
    const temp = parseInt(match[1], 10);
    return {
      type: 'upper_bound',
      low: temp,
      high: Infinity,
      unit: 'C',
      label: `${temp}°C or higher`,
    };
  }

  // Pattern: {N}-{M}f (Fahrenheit range)
  match = bucketPart.match(/^(\d+)-(\d+)f$/);
  if (match) {
    const low = parseInt(match[1], 10);
    const high = parseInt(match[2], 10);
    return {
      type: 'range',
      low,
      high,
      unit: 'F',
      label: `${low}-${high}°F`,
    };
  }

  // Pattern: {N}forbelow
  match = bucketPart.match(/^(\d+)forbelow$/);
  if (match) {
    const temp = parseInt(match[1], 10);
    return {
      type: 'lower_bound',
      low: -Infinity,
      high: temp,
      unit: 'F',
      label: `${temp}°F or below`,
    };
  }

  // Pattern: {N}forhigher
  match = bucketPart.match(/^(\d+)forhigher$/);
  if (match) {
    const temp = parseInt(match[1], 10);
    return {
      type: 'upper_bound',
      low: temp,
      high: Infinity,
      unit: 'F',
      label: `${temp}°F or higher`,
    };
  }

  return null;
}
