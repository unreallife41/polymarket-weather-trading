// ============================================================
// Settlement Processor
// Settles expired positions, calculates PnL, updates calibration
// ============================================================

import logger from '../../utils/logger';
import {
  getExpiredPositions,
  getOpenTradeByMarket,
  updatePositionStatus,
  updateTradeStatus,
  updateForecastActual,
  insertPortfolioSnapshot,
  getPortfolioSnapshot,
} from '../../database';
import { updateCalibration } from '../calibration/BiasCalibrator';
import { ForecastSource } from '../../types';
import { getActualTemperature } from './ActualTemperatureService';
import { config } from '../../config';

// ============================================================
// Settlement Logic
// ============================================================

/**
 * Box-Muller transform: generate a standard normal random variate N(0,1)
 */
function normalRandom(): number {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Determine if actual temperature falls in the bucket.
 * Parses bucket_label to determine bucket type and boundaries.
 *
 * Polymarket settles on whole-degree temperature from Weather Underground.
 * - single "13°C": actual == 13
 * - range "56-57°F": 56 <= actual <= 57
 * - lower_bound "4°C or below": actual <= 4
 * - upper_bound "20°C or higher": actual >= 20
 */
function isActualInBucket(
  actualTemp: number,
  bucketLabel: string | undefined,
  targetTemp: number
): boolean {
  if (!bucketLabel) {
    return actualTemp === targetTemp;
  }

  const label = bucketLabel.toLowerCase();

  // lower_bound: "4°C or below" / "52°F or below"
  if (label.includes('or below')) {
    return actualTemp <= targetTemp;
  }

  // upper_bound: "20°C or higher" / "80°F or higher"
  if (label.includes('or higher')) {
    return actualTemp >= targetTemp;
  }

  // range: "56-57°F" - extract low and high
  const rangeMatch = bucketLabel.match(/(-?\d+)-(-?\d+)/);
  if (rangeMatch) {
    const low = parseInt(rangeMatch[1], 10);
    const high = parseInt(rangeMatch[2], 10);
    return actualTemp >= low && actualTemp <= high;
  }

  // single: "13°C" or "72°F"
  return actualTemp === targetTemp;
}

/**
 * Settle all expired positions.
 *
 * In simulation mode, uses the stored forecast temperature (rounded to
 * whole degree) as the settlement temperature. This is deterministic
 * and matches how the system would behave if the forecast were perfect.
 *
 * @returns Settlement summary with counts and total PnL
 */
export async function settleExpiredPositions(): Promise<{
  settled: number;
  wins: number;
  losses: number;
  totalPnl: number;
}> {
  logger.info('[settlement][start] Checking for expired positions', {
    timestamp: new Date().toISOString(),
  });

  const expired = getExpiredPositions();

  if (expired.length === 0) {
    logger.info('[settlement][none] No expired positions found');
    return { settled: 0, wins: 0, losses: 0, totalPnl: 0 };
  }

  logger.info('[settlement][batch] Found expired positions to settle', {
    count: expired.length,
    cities: [...new Set(expired.map(p => p.city))].join(', '),
    targetDates: [...new Set(expired.map(p => p.targetDate))].join(', '),
  });

  let wins = 0;
  let losses = 0;
  let totalPnl = 0;

  for (const position of expired) {
    try {
      // Find the corresponding open trade
      const trade = getOpenTradeByMarket(position.marketId, position.city);

      if (!trade) {
        logger.warn('[settlement] No matching trade for position', {
          positionId: position.positionId.slice(0, 8),
          marketId: position.marketId.slice(0, 12),
          city: position.city,
        });
        // Still settle the position to unblock the system
        updatePositionStatus(position.positionId, 'settled_loss', -position.totalCost, new Date().toISOString());
        losses++;
        totalPnl -= position.totalCost;
        continue;
      }

      // Determine settlement temperature
      // Priority: actual observed temperature > simulation noise
      const forecastMax = trade.forecastMax || 0;
      const forecastSigma = trade.forecastSigma || 2.0;
      let settlementTemp: number;
      let settlementSource: string;

      // Try to fetch actual observed temperature (Open-Meteo)
      const actualResult = await getActualTemperature(position.city, position.targetDate);

      if (actualResult) {
        // Use real observed temperature
        settlementTemp = actualResult.temp;
        settlementSource = actualResult.source;
        logger.info('[settlement][actual] Using actual temperature for settlement', {
          city: position.city, targetDate: position.targetDate,
          actualTemp: settlementTemp, rawTemp: actualResult.rawTemp.toFixed(1),
          forecastMax: forecastMax.toFixed(1), error: (settlementTemp - forecastMax).toFixed(1),
          source: actualResult.source,
        });
      } else if (config.tradingMode === 'simulation') {
        // Simulation fallback: add Gaussian noise to forecast
        // Without noise, forecast === settlement temp → 100% win rate (circular logic).
        const noise = normalRandom() * forecastSigma;
        settlementTemp = Math.round(forecastMax + noise);
        settlementSource = 'simulation';
        logger.debug('[settlement][sim] Using simulated temperature', {
          city: position.city, forecastMax: forecastMax.toFixed(1),
          noise: noise.toFixed(2), sigma: forecastSigma.toFixed(2),
          settlementTemp,
        });
      } else {
        // Shadow/live mode: skip settlement if actual data not available
        logger.warn('[settlement][skip] Actual temperature not available, skipping settlement', {
          city: position.city, targetDate: position.targetDate,
          mode: config.tradingMode,
        });
        continue;
      }

      // Determine if actual temp falls in the bucket (YES outcome)
      const yesOutcome = isActualInBucket(
        settlementTemp,
        position.bucketLabel,
        position.targetTemp
      );

      // For BUY_NO: win if YES did NOT happen (temp NOT in bucket)
      // For BUY_YES: win if YES happened (temp IS in bucket)
      const isWin = position.side === 'BUY_NO' ? !yesOutcome : yesOutcome;

      // Calculate PnL
      // Win: shares pay out $1 each → pnl = shares - totalCost
      // Loss: shares worth $0 → pnl = -totalCost
      const pnl = isWin
        ? position.shares * 1.0 - position.totalCost
        : -position.totalCost;

      if (isWin) wins++;
      else losses++;
      totalPnl += pnl;

      const status = isWin ? 'settled_win' as const : 'settled_loss' as const;
      const settledAt = new Date().toISOString();

      // Update position status (with settlement audit data)
      updatePositionStatus(position.positionId, status, pnl, settledAt, settlementTemp, settlementSource);

      // Update trade status (with settlement audit data)
      updateTradeStatus(trade.tradeId, status, pnl, settlementTemp, settledAt, settlementSource);

      // Update calibration data (EWMA bias correction)
      if (trade.forecastMax != null && trade.dataSource) {
        updateCalibration(
          position.city,
          trade.dataSource as ForecastSource,
          trade.forecastMax,
          settlementTemp
        );
      }

      // Update forecast_history with actual temperature
      updateForecastActual(
        position.city,
        position.targetDate,
        settlementTemp,
        settlementSource
      );

      logger.info('[settlement][settled] Position settled', {
        positionId: position.positionId.slice(0, 8),
        city: position.city,
        targetDate: position.targetDate,
        bucket: position.bucketLabel,
        settlementTemp,
        forecastMax: forecastMax.toFixed(1),
        forecastError: (settlementTemp - forecastMax).toFixed(1),
        settlementSource,
        yesOutcome,
        side: position.side,
        result: status,
        pnl: pnl.toFixed(2),
        shares: position.shares.toFixed(2),
        totalCost: position.totalCost.toFixed(2),
      });
    } catch (error) {
      logger.error('[settlement] Error settling position', {
        positionId: position.positionId.slice(0, 8),
        error: (error as Error).message,
      });
    }
  }

  // Save portfolio snapshot after settlement batch
  const snapshot = getPortfolioSnapshot();
  insertPortfolioSnapshot(snapshot);

  logger.info('[settlement][summary] Settlement complete', {
    settled: expired.length,
    wins,
    losses,
    totalPnl: totalPnl.toFixed(2),
    portfolio: {
      totalCapital: snapshot.totalCapital.toFixed(2),
      deployed: snapshot.deployedCapital.toFixed(2),
      available: snapshot.availableCapital.toFixed(2),
      winRate: snapshot.winRate.toFixed(1),
    },
  });

  return { settled: expired.length, wins, losses, totalPnl };
}
