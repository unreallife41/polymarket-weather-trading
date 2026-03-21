// ============================================================
// Position Monitor
// Tracks prices, unrealized PnL, and forecasts for open positions
// Runs during capacity-full cycles to make use of scan data
// ============================================================

import logger from '../../utils/logger';
import { getOpenPositions, updatePositionPrice } from '../../database';
import { getBestPrices } from '../polymarket/CLOBClient';
import { getForecast } from '../forecast/ForecastRouter';
import { WeatherEvent, Position } from '../../types';

// Alert thresholds
const PRICE_DROP_ALERT_PCT = 0.05; // 5% drop from entry triggers warning
const PRICE_DROP_SEVERE_PCT = 0.10; // 10% drop triggers severe warning

/**
 * Monitor all open positions: update prices, calculate unrealized PnL,
 * check for significant price movements, and refresh forecasts.
 *
 * Called during capacity-full cycles so the system does useful work
 * instead of idling.
 *
 * @param events - Scanned weather events (used to match market data)
 * @returns Monitoring summary
 */
export async function monitorPositions(events: WeatherEvent[]): Promise<{
  monitored: number;
  priceUpdated: number;
  forecastRefreshed: number;
  alerts: number;
  totalUnrealizedPnl: number;
}> {
  const positions = getOpenPositions();

  if (positions.length === 0) {
    return { monitored: 0, priceUpdated: 0, forecastRefreshed: 0, alerts: 0, totalUnrealizedPnl: 0 };
  }

  // Build a lookup from marketId to current market data from scanned events
  const marketPriceMap = new Map<string, { noPrice: number; yesPrice: number }>();
  for (const event of events) {
    for (const market of event.markets) {
      marketPriceMap.set(market.marketId, {
        noPrice: market.noPrice,
        yesPrice: market.yesPrice,
      });
    }
  }

  let priceUpdated = 0;
  let forecastRefreshed = 0;
  let alerts = 0;
  let totalUnrealizedPnl = 0;

  // Track unique city+date pairs for forecast refresh
  const forecastKeys = new Set<string>();

  for (const position of positions) {
    try {
      // --- Price monitoring ---
      let currentNoPrice: number | null = null;

      // First try to get price from scanned event data (free, already fetched)
      const marketData = marketPriceMap.get(position.marketId);
      if (marketData) {
        currentNoPrice = marketData.noPrice;
      }

      // If not found in events (market might be closed/delisted), try CLOB directly
      // Only do this for a limited number to avoid rate limits
      if (currentNoPrice === null && priceUpdated < 10) {
        const trade = await getTradeTokenId(position);
        if (trade) {
          const prices = await getBestPrices(trade);
          if (prices) {
            // For BUY_NO positions, the "price" is how much NO costs
            currentNoPrice = position.side === 'BUY_NO'
              ? prices.bestBid // What we could sell for
              : prices.bestAsk;
          }
        }
      }

      if (currentNoPrice !== null) {
        // Calculate unrealized PnL for BUY_NO position:
        // Current value = shares * currentNoPrice
        // Unrealized PnL = currentValue - totalCost
        const currentValue = position.shares * currentNoPrice;
        const unrealizedPnl = currentValue - position.totalCost;

        // Update database
        updatePositionPrice(position.positionId, currentNoPrice, unrealizedPnl);
        priceUpdated++;
        totalUnrealizedPnl += unrealizedPnl;

        // --- Price alert checks ---
        const priceDrop = position.avgEntryPrice - currentNoPrice;
        const priceDropPct = priceDrop / position.avgEntryPrice;

        if (priceDropPct >= PRICE_DROP_SEVERE_PCT) {
          logger.warn('[monitor][alert][severe] Significant price drop', {
            city: position.city,
            bucket: position.bucketLabel,
            entryPrice: position.avgEntryPrice.toFixed(3),
            currentPrice: currentNoPrice.toFixed(3),
            dropPct: (priceDropPct * 100).toFixed(1) + '%',
            unrealizedPnl: unrealizedPnl.toFixed(2),
            positionId: position.positionId.slice(0, 8),
          });
          alerts++;
        } else if (priceDropPct >= PRICE_DROP_ALERT_PCT) {
          logger.warn('[monitor][alert] Price drop detected', {
            city: position.city,
            bucket: position.bucketLabel,
            entryPrice: position.avgEntryPrice.toFixed(3),
            currentPrice: currentNoPrice.toFixed(3),
            dropPct: (priceDropPct * 100).toFixed(1) + '%',
            unrealizedPnl: unrealizedPnl.toFixed(2),
          });
          alerts++;
        }

        logger.debug('[monitor][price] Position price updated', {
          city: position.city,
          bucket: position.bucketLabel,
          entry: position.avgEntryPrice.toFixed(3),
          current: currentNoPrice.toFixed(3),
          unrealizedPnl: unrealizedPnl.toFixed(2),
        });
      }

      // --- Forecast refresh for calibration ---
      const forecastKey = `${position.city}:${position.targetDate}`;
      if (!forecastKeys.has(forecastKey)) {
        forecastKeys.add(forecastKey);
        // getForecast() handles caching internally (30min refresh)
        // and insertForecastHistory() is called automatically
        const forecast = await getForecast(position.city, position.targetDate);
        if (forecast) {
          forecastRefreshed++;
          logger.debug('[monitor][forecast] Forecast refreshed for held position', {
            city: position.city,
            targetDate: position.targetDate,
            forecastMax: forecast.forecastMax.toFixed(1),
            source: forecast.source,
          });
        }
      }
    } catch (error) {
      logger.error('[monitor] Error monitoring position', {
        positionId: position.positionId.slice(0, 8),
        city: position.city,
        error: (error as Error).message,
      });
    }
  }

  logger.info('[monitor][summary] Position monitoring complete', {
    monitored: positions.length,
    priceUpdated,
    forecastRefreshed,
    alerts,
    totalUnrealizedPnl: totalUnrealizedPnl.toFixed(2),
  });

  return {
    monitored: positions.length,
    priceUpdated,
    forecastRefreshed,
    alerts,
    totalUnrealizedPnl,
  };
}

/**
 * Get the NO token ID for a position by looking up the matching trade.
 * Returns the token_id from the trade record, or null.
 */
async function getTradeTokenId(position: Position): Promise<string | null> {
  // In simulation mode, we don't have real token IDs
  // The CLOB lookup requires a token_id which we only have in live mode
  // For now, return null - prices will come from event scan data instead
  return null;
}
