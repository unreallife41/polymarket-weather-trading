// ============================================================
// Polymarket Gamma API Client - Market Discovery
// ============================================================

import logger from '../../utils/logger';
import { withRetryIf, RetryableErrors } from '../../utils/retry';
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
    const url = `${config.gammaApiUrl}/events?tag_slug=weather&closed=false&limit=200`;

    const events = await withRetryIf<GammaEvent[]>(
      async () => {
        const t0 = Date.now();
        const response = await fetch(url);
        const latencyMs = Date.now() - t0;

        if (!response.ok) {
          throw new Error(`Gamma API ${response.status}: ${response.statusText} (${latencyMs}ms)`);
        }

        return await response.json() as GammaEvent[];
      },
      (error) => RetryableErrors.isRetryable(error),
      {
        maxRetries: 3,
        baseDelayMs: 5000,
        maxDelayMs: 45000,
        onRetry: (error, attempt) => {
          logger.warn('[gamma][retry] Retrying discovery', {
            attempt, error: error.message,
          });
        },
      }
    );

    // Filter and parse weather events
    const weatherEvents: WeatherEvent[] = [];
    let slugMatchCount = 0;
    let parseFailCount = 0;
    let cityMissCount = 0;
    let marketParseFailCount = 0;

    for (const event of events) {
      if (!event.slug.startsWith('highest-temperature-in-')) continue;
      slugMatchCount++;

      const parsedEvent = parseEventSlug(event.slug);
      if (!parsedEvent) {
        parseFailCount++;
        logger.debug('[gamma][parse] Failed to parse event slug', { slug: event.slug });
        continue;
      }

      const { city: citySlug, date: targetDate } = parsedEvent;
      const cityConfig = getCityFromSlug(citySlug);
      if (!cityConfig) {
        cityMissCount++;
        logger.debug('[gamma][skip] City not configured', { citySlug, eventSlug: event.slug });
        continue;
      }

      // Parse all markets for this event
      const markets: WeatherMarket[] = [];
      let totalVolume = 0;
      let totalLiquidity = 0;
      let eventMarketFails = 0;

      for (const market of event.markets) {
        const bucket = parseMarketSlug(market.slug, citySlug);
        if (!bucket) {
          eventMarketFails++;
          marketParseFailCount++;
          logger.debug('[gamma][parse] Failed to parse market slug', { slug: market.slug, city: citySlug });
          continue;
        }

        // Parse outcome prices
        let outcomePrices: number[] = [];
        try {
          const pricesArray = JSON.parse(market.outcomePrices);
          outcomePrices = pricesArray.map((p: string) => parseFloat(p));
        } catch (err) {
          marketParseFailCount++;
          logger.warn('[gamma][parse] Failed to parse outcome prices', { slug: market.slug });
          continue;
        }

        // Parse token IDs
        let tokenIds: string[] = [];
        try {
          tokenIds = JSON.parse(market.clobTokenIds);
        } catch (err) {
          marketParseFailCount++;
          logger.warn('[gamma][parse] Failed to parse token IDs', { slug: market.slug });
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
          volume: Number(market.volume) || 0,
          liquidity: Number(market.liquidity) || 0,
          endDate: market.endDate || event.endDate || '',
          active: market.active !== false,
          description: event.description,
        };

        markets.push(weatherMarket);
        totalVolume += weatherMarket.volume;
        totalLiquidity += weatherMarket.liquidity;
      }

      if (markets.length === 0) continue;

      // Log per-event market summary for analyst
      const noPrices = markets.map(m => m.noPrice);
      const avgNo = noPrices.reduce((a, b) => a + b, 0) / noPrices.length;
      logger.debug('[gamma][event] Parsed event', {
        city: cityConfig.name, targetDate, unit: cityConfig.unit,
        markets: markets.length, failedMarkets: eventMarketFails,
        volume: totalVolume.toFixed(0), liquidity: totalLiquidity.toFixed(0),
        avgNoPrice: avgNo.toFixed(3),
        noPriceRange: `${Math.min(...noPrices).toFixed(3)}-${Math.max(...noPrices).toFixed(3)}`,
      });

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

    const totalMarkets = weatherEvents.reduce((sum, e) => sum + e.markets.length, 0);
    const totalVol = weatherEvents.reduce((sum, e) => sum + (Number(e.totalVolume) || 0), 0);
    const totalLiq = weatherEvents.reduce((sum, e) => sum + (Number(e.totalLiquidity) || 0), 0);
    logger.info('[gamma][discovery] Scan complete', {
      totalApiEvents: events.length, slugMatches: slugMatchCount,
      weatherEvents: weatherEvents.length, totalMarkets,
      parseFailures: parseFailCount, cityMisses: cityMissCount,
      marketParseFailures: marketParseFailCount,
      totalVolume: totalVol.toFixed(0), totalLiquidity: totalLiq.toFixed(0),
    });
    return weatherEvents;
  } catch (error) {
    logger.error('[gamma][error] Exception during discovery', { error: (error as Error).message });
    return [];
  }
}

// ============================================================
// Market Resolution Query
// ============================================================

export interface MarketResolution {
  resolved: boolean;       // Whether the market has been resolved
  yesWins: boolean;        // True if YES outcome won
  closedTime: string | null;  // When the market was resolved
  source: string;          // 'polymarket'
}

/**
 * Check if a specific market has been resolved on Polymarket.
 *
 * After a market's endDate passes, Polymarket's oracle automatically
 * resolves it within ~5-10 hours. Resolution is indicated by:
 * - closed=true
 * - outcomePrices=["1","0"] (YES wins) or ["0","1"] (NO wins)
 *
 * @param marketId - Gamma market ID
 * @returns Resolution result, or null if the API call fails
 */
export async function getMarketResolution(marketId: string): Promise<MarketResolution | null> {
  try {
    const url = `${config.gammaApiUrl}/markets/${marketId}`;

    const market = await withRetryIf<GammaMarket & {
      closed?: boolean;
      closedTime?: string;
      resolvedBy?: string;
      automaticallyResolved?: boolean;
    }>(
      async () => {
        const t0 = Date.now();
        const response = await fetch(url);
        const latencyMs = Date.now() - t0;

        if (!response.ok) {
          throw new Error(`Gamma API ${response.status}: ${response.statusText} (${latencyMs}ms)`);
        }

        return await response.json() as GammaMarket & {
          closed?: boolean;
          closedTime?: string;
          resolvedBy?: string;
          automaticallyResolved?: boolean;
        };
      },
      (error) => RetryableErrors.isRetryable(error),
      {
        maxRetries: 3,
        baseDelayMs: 5000,
        maxDelayMs: 45000,
        onRetry: (error, attempt) => {
          logger.warn('[gamma][retry] Retrying resolution check', {
            marketId, attempt, error: error.message,
          });
        },
      }
    );

    if (!market.closed) {
      logger.debug('[gamma][resolution] Market not yet resolved', { marketId });
      return { resolved: false, yesWins: false, closedTime: null, source: 'polymarket' };
    }

    // Parse outcome prices to determine winner
    let outcomePrices: number[] = [];
    try {
      const pricesArray = JSON.parse(market.outcomePrices);
      outcomePrices = pricesArray.map((p: string) => parseFloat(p));
    } catch {
      logger.warn('[gamma][resolution] Failed to parse outcome prices', { marketId, outcomePrices: market.outcomePrices });
      return null;
    }

    // outcomePrices[0] = YES price, outcomePrices[1] = NO price
    // Resolved: ["1","0"] = YES wins, ["0","1"] = NO wins
    const yesWins = outcomePrices[0] >= 0.99;

    logger.info('[gamma][resolution] Market resolved', {
      marketId,
      yesWins,
      outcomePrices: outcomePrices.map(p => p.toFixed(2)).join(','),
      closedTime: market.closedTime || 'unknown',
      resolvedBy: market.resolvedBy?.slice(0, 10) || 'unknown',
      automaticallyResolved: market.automaticallyResolved,
    });

    return {
      resolved: true,
      yesWins,
      closedTime: market.closedTime || null,
      source: 'polymarket',
    };
  } catch (error) {
    logger.warn('[gamma][resolution] Exception checking resolution', {
      marketId, error: (error as Error).message,
    });
    return null;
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
