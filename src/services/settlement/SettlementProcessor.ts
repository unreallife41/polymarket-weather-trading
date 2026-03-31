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
  insertSourceDivergence,
  getUnsettledShadowSignals,
  settleShadowSignal,
} from '../../database';
import { updateCalibration } from '../calibration/BiasCalibrator';
import { ForecastSource } from '../../types';
import { getActualTemperature } from './ActualTemperatureService';
import { getMarketResolution } from '../polymarket/GammaClient';
import { config } from '../../config';

// Polymarket oracle typically resolves 5-10h after endDate.
// We wait at least this many hours before even querying the Gamma API,
// to avoid thousands of unnecessary API calls (74 positions * 12 checks/h * 6h = 5,328 calls).
const RESOLUTION_MIN_WAIT_HOURS = 6;
// Max hours to wait for Polymarket resolution before falling back
const RESOLUTION_MAX_WAIT_HOURS = 24;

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
 * Infer WU temperature from bucket label (midpoint for ranges).
 * Used to approximate Weather Underground's reported temperature
 * based on which Polymarket bucket the YES outcome resolved to.
 */
function inferWuTempFromBucket(bucketLabel: string | undefined, targetTemp: number): number | null {
  if (!bucketLabel) return targetTemp;
  const label = bucketLabel.toLowerCase();

  // lower_bound: "4°C or below" — we can't infer exact temp, use targetTemp as upper bound
  if (label.includes('or below')) return targetTemp;

  // upper_bound: "20°C or higher" — we can't infer exact temp, use targetTemp as lower bound
  if (label.includes('or higher')) return targetTemp;

  // range: "56-57°F" — use midpoint
  const rangeMatch = bucketLabel.match(/(-?\d+)-(-?\d+)/);
  if (rangeMatch) {
    const low = parseInt(rangeMatch[1], 10);
    const high = parseInt(rangeMatch[2], 10);
    return (low + high) / 2;
  }

  // single: "13°C" — exact value
  return targetTemp;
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
  let waitEarly = 0;
  let waitResolution = 0;
  let skipped = 0;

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

      // Determine settlement outcome
      // Priority chain:
      //   1. Polymarket actual resolution (most accurate - the REAL market outcome)
      //   2. Open-Meteo actual temperature (cross-reference)
      //   3. Simulation noise (last resort, in simulation mode only)
      const forecastMax = trade.forecastMax || 0;
      const forecastSigma = trade.forecastSigma || 2.0;
      let settlementTemp: number | null = null;
      let settlementSource: string;
      let isWin: boolean;
      let yesOutcome: boolean;

      // --- Priority 1: Check Polymarket actual resolution ---
      // Skip Gamma API call if too early (oracle resolves 5-10h after endDate)
      const expiresAt = new Date(position.expiresAt || '').getTime();
      const hoursSinceExpiry = (Date.now() - expiresAt) / (1000 * 60 * 60);

      const resolution = hoursSinceExpiry >= RESOLUTION_MIN_WAIT_HOURS
        ? await getMarketResolution(position.marketId)
        : null;

      if (hoursSinceExpiry < RESOLUTION_MIN_WAIT_HOURS) {
        // Too early — Polymarket oracle hasn't resolved yet, skip without API call
        logger.info('[settlement][wait-early] Too early for Polymarket resolution', {
          city: position.city, targetDate: position.targetDate,
          hoursSinceExpiry: hoursSinceExpiry.toFixed(1),
          minWaitHours: RESOLUTION_MIN_WAIT_HOURS,
        });
        waitEarly++;
        continue;
      } else if (resolution && resolution.resolved) {
        // Use Polymarket's actual outcome — this is the definitive result
        yesOutcome = resolution.yesWins;
        isWin = position.side === 'BUY_NO' ? !yesOutcome : yesOutcome;
        settlementSource = 'polymarket';

        // Also fetch actual temp for calibration logging (non-blocking)
        const actualResult = await getActualTemperature(position.city, position.targetDate);
        settlementTemp = actualResult?.temp ?? null;

        logger.info('[settlement][polymarket] Using Polymarket resolution', {
          city: position.city, targetDate: position.targetDate,
          bucket: position.bucketLabel, yesOutcome, side: position.side, isWin,
          closedTime: resolution.closedTime,
          actualTemp: settlementTemp, forecastMax: forecastMax.toFixed(1),
        });
      } else if (resolution && !resolution.resolved) {
        // Market not yet resolved on Polymarket — check if we should keep waiting
        if (hoursSinceExpiry < RESOLUTION_MAX_WAIT_HOURS) {
          // Still within wait window — skip and retry next cycle
          logger.info('[settlement][wait] Waiting for Polymarket resolution', {
            city: position.city, targetDate: position.targetDate,
            marketId: position.marketId.slice(0, 12),
            hoursSinceExpiry: hoursSinceExpiry.toFixed(1),
            maxWaitHours: RESOLUTION_MAX_WAIT_HOURS,
          });
          waitResolution++;
          continue;
        }

        // Exceeded wait time — fall through to Open-Meteo / simulation
        logger.warn('[settlement][timeout] Polymarket resolution timeout, using fallback', {
          city: position.city, targetDate: position.targetDate,
          hoursSinceExpiry: hoursSinceExpiry.toFixed(1),
        });

        // --- Priority 2: Open-Meteo actual temperature ---
        const actualResult = await getActualTemperature(position.city, position.targetDate);

        if (actualResult) {
          settlementTemp = actualResult.temp;
          settlementSource = actualResult.source;
          yesOutcome = isActualInBucket(settlementTemp, position.bucketLabel, position.targetTemp);
          isWin = position.side === 'BUY_NO' ? !yesOutcome : yesOutcome;
          logger.info('[settlement][actual] Using actual temperature for settlement', {
            city: position.city, targetDate: position.targetDate,
            actualTemp: settlementTemp, rawTemp: actualResult.rawTemp.toFixed(1),
            forecastMax: forecastMax.toFixed(1), error: (settlementTemp - forecastMax).toFixed(1),
            source: actualResult.source,
          });
        } else if (config.tradingMode === 'simulation') {
          // --- Priority 3: Simulation (last resort) ---
          const noise = normalRandom() * forecastSigma;
          settlementTemp = Math.round(forecastMax + noise);
          settlementSource = 'simulation';
          yesOutcome = isActualInBucket(settlementTemp, position.bucketLabel, position.targetTemp);
          isWin = position.side === 'BUY_NO' ? !yesOutcome : yesOutcome;
          logger.debug('[settlement][sim] Using simulated temperature', {
            city: position.city, forecastMax: forecastMax.toFixed(1),
            noise: noise.toFixed(2), sigma: forecastSigma.toFixed(2), settlementTemp,
          });
        } else {
          logger.warn('[settlement][skip] No resolution source available', {
            city: position.city, targetDate: position.targetDate, mode: config.tradingMode,
          });
          skipped++;
          continue;
        }
      } else {
        // Gamma API call failed — fall through to Open-Meteo / simulation
        logger.warn('[settlement][gamma-fail] Could not check Polymarket, using fallback', {
          city: position.city, marketId: position.marketId.slice(0, 12),
        });

        const actualResult = await getActualTemperature(position.city, position.targetDate);

        if (actualResult) {
          settlementTemp = actualResult.temp;
          settlementSource = actualResult.source;
          yesOutcome = isActualInBucket(settlementTemp, position.bucketLabel, position.targetTemp);
          isWin = position.side === 'BUY_NO' ? !yesOutcome : yesOutcome;
        } else if (config.tradingMode === 'simulation') {
          const noise = normalRandom() * forecastSigma;
          settlementTemp = Math.round(forecastMax + noise);
          settlementSource = 'simulation';
          yesOutcome = isActualInBucket(settlementTemp, position.bucketLabel, position.targetTemp);
          isWin = position.side === 'BUY_NO' ? !yesOutcome : yesOutcome;
        } else {
          skipped++;
          continue;
        }
      }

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
      updatePositionStatus(position.positionId, status, pnl, settledAt, settlementTemp ?? undefined, settlementSource);

      // Update trade status (with settlement audit data)
      updateTradeStatus(trade.tradeId, status, pnl, settlementTemp ?? undefined, settledAt, settlementSource);

      // Update calibration data (EWMA bias correction) — only if we have actual temp
      if (trade.forecastMax != null && trade.dataSource && settlementTemp != null) {
        updateCalibration(
          position.city,
          trade.dataSource as ForecastSource,
          trade.forecastMax,
          settlementTemp
        );
      }

      // Update forecast_history with actual temperature — only if we have actual temp
      if (settlementTemp != null) {
        updateForecastActual(
          position.city,
          position.targetDate,
          settlementTemp,
          settlementSource
        );
      }

      logger.info('[settlement][settled] Position settled', {
        positionId: position.positionId.slice(0, 8),
        city: position.city,
        targetDate: position.targetDate,
        bucket: position.bucketLabel,
        settlementTemp: settlementTemp ?? 'N/A (polymarket resolution)',
        forecastMax: forecastMax.toFixed(1),
        forecastError: settlementTemp != null ? (settlementTemp - forecastMax).toFixed(1) : 'N/A',
        settlementSource,
        yesOutcome,
        side: position.side,
        result: status,
        pnl: pnl.toFixed(2),
        shares: position.shares.toFixed(2),
        totalCost: position.totalCost.toFixed(2),
      });

      // P1-6 + P2-7: Record source divergence for WU-OM tracking
      try {
        const wuInferred = yesOutcome
          ? inferWuTempFromBucket(position.bucketLabel, position.targetTemp)
          : null; // NO wins — bucket was NOT the actual, can't infer WU temp
        const divergence = (wuInferred != null && settlementTemp != null)
          ? wuInferred - settlementTemp
          : null;

        insertSourceDivergence({
          city: position.city,
          targetDate: position.targetDate,
          bucketLabel: position.bucketLabel || `${position.targetTemp}`,
          pmOutcome: yesOutcome ? 'yes' : 'no',
          wuInferredTemp: wuInferred,
          omActualTemp: settlementTemp,
          divergence,
          settlementSource,
        });

        if (divergence != null && Math.abs(divergence) > 2) {
          logger.warn('[settlement][source-divergence] Large WU-OM gap detected', {
            city: position.city, targetDate: position.targetDate,
            bucket: position.bucketLabel, wuInferred, omActual: settlementTemp,
            divergence: divergence.toFixed(1),
          });
        }
      } catch (divErr) {
        logger.debug('[settlement][source-divergence] Failed to record', {
          error: (divErr as Error).message,
        });
      }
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

  const actualSettled = wins + losses;
  logger.info('[settlement][summary] Settlement complete', {
    checked: expired.length,
    settled: actualSettled,
    waitEarly,
    waitResolution,
    skipped,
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

  // -------------------------------------------------------
  // Phase 1: Settle BUY_YES shadow signals
  // For each settled position, check if there are matching
  // shadow signals for the same city+date and resolve them.
  // -------------------------------------------------------
  try {
    const settledCityDates = new Set<string>();
    for (const position of expired) {
      if (position.settledAt || wins + losses > 0) {
        settledCityDates.add(`${position.city}|${position.targetDate}`);
      }
    }

    let shadowSettled = 0;
    let shadowWins = 0;
    let shadowLosses = 0;
    let shadowPnl = 0;

    for (const key of settledCityDates) {
      const [city, targetDate] = key.split('|');
      const shadowSignals = getUnsettledShadowSignals(city, targetDate);

      for (const shadow of shadowSignals) {
        // Check if the shadow signal's bucket was the winning bucket
        // We need to check via Polymarket market resolution
        try {
          const resolution = await getMarketResolution(shadow.marketId);
          if (!resolution) continue; // Not yet resolved

          const yesWins = resolution.yesWins;
          const isWin = yesWins; // BUY_YES wins when YES wins
          const shares = shadow.hypotheticalCost / shadow.yesPrice;
          const pnl = isWin
            ? shares * 1.0 - shadow.hypotheticalCost  // Win: shares * $1 - cost
            : -shadow.hypotheticalCost;                  // Lose: full cost

          settleShadowSignal(
            shadow.signalId,
            yesWins ? 'yes_wins' : 'no_wins',
            isWin,
            pnl,
            'polymarket'
          );

          shadowSettled++;
          if (isWin) {
            shadowWins++;
          } else {
            shadowLosses++;
          }
          shadowPnl += pnl;

          logger.info('[settlement][shadow] BUY_YES shadow settled', {
            city, targetDate, bucket: shadow.bucketLabel,
            yesPrice: shadow.yesPrice.toFixed(3),
            isWin, pnl: pnl.toFixed(2),
          });
        } catch (err) {
          // Non-critical, will retry next cycle
        }
      }
    }

    if (shadowSettled > 0) {
      logger.info('[settlement][shadow][summary] BUY_YES shadow settlement', {
        settled: shadowSettled, wins: shadowWins, losses: shadowLosses,
        pnl: shadowPnl.toFixed(2),
      });
    }
  } catch (shadowErr) {
    logger.debug('[settlement][shadow] Shadow settlement error', {
      error: (shadowErr as Error).message,
    });
  }

  return { settled: actualSettled, wins, losses, totalPnl };
}
