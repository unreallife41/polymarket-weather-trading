// ============================================================
// Weather Trading Engine - Main Scan-Evaluate-Execute Loop
// ============================================================

import { randomUUID } from 'crypto';
import logger from '../utils/logger';
import { config } from '../config';
import { CITIES } from '../config/cities';
import { discoverWeatherEvents } from '../services/polymarket/GammaClient';
import { getOrderBook } from '../services/polymarket/CLOBClient';
import { getForecast } from '../services/forecast/ForecastRouter';
import { calibrateForecast } from '../services/calibration/BiasCalibrator';
import {
  calculateTemperatureProbabilities,
  calculateEdge,
} from '../math/probability';
import { calculateKellySize } from '../math/kelly';
import { checkRisk, checkMarketQuality } from './RiskEngine';
import { settleExpiredPositions } from '../services/settlement/SettlementProcessor';
import { monitorPositions } from '../services/monitoring/PositionMonitor';
import {
  insertSignal,
  insertTrade,
  insertPosition,
  getOpenPositions,
  markSignalExecuted,
  markSignalRejected,
  getPortfolioSnapshot,
  insertShadowSignal,
  insertScanCycle,
  insertMarketSnapshotBatch,
  purgeOldMarketSnapshots,
} from '../database';
import { simulateOrder, isSimulationMode } from '../services/polymarket/CLOBClient';
import {
  WeatherEvent,
  WeatherMarket,
  TradingSignal,
  TradeRecord,
  Position,
  CalibratedForecast,
} from '../types';

// ============================================================
// Global State
// ============================================================

let engineRunning = false;
let scanInterval: NodeJS.Timeout | null = null;

// ============================================================
// Main Engine Functions
// ============================================================

/**
 * Scan: Discover all active weather events from Polymarket
 */
export async function scan(): Promise<WeatherEvent[]> {
  logger.info('[WeatherEngine] Scanning for weather events...');
  const events = await discoverWeatherEvents();
  logger.info('[WeatherEngine] Found active weather events', { count: events.length });
  return events;
}

/**
 * Evaluate: Analyze all events and generate trading signals
 */
export async function evaluate(events: WeatherEvent[]): Promise<TradingSignal[]> {
  logger.info('[WeatherEngine] Evaluating events for trading opportunities...');
  const signals: TradingSignal[] = [];

  // Pre-filter: skip events whose settlement time has already passed
  const now = Date.now();
  const minHoursBeforeSettlement = config.risk.minHoursBeforeSettlement || 3;
  let skippedSettled = 0;
  let shadowSignalCount = 0;

  for (const event of events) {
    // Check if event has already settled or is too close
    const settlementTime = new Date(event.targetDate + 'T12:00:00Z').getTime();
    const hoursRemaining = (settlementTime - now) / (1000 * 60 * 60);
    if (hoursRemaining < minHoursBeforeSettlement) {
      skippedSettled++;
      continue;
    }

    // Get city config
    const cityConfig = CITIES[event.city];
    if (!cityConfig) {
      logger.warn('[WeatherEngine] City not configured', { city: event.city });
      continue;
    }

    // P0-3: City blacklist — skip cities with known large data source divergence
    if (config.risk.cityBlacklist.includes(event.city)) {
      logger.debug('[evaluate][skip][blacklist] City paused due to data source divergence', { city: event.city });
      continue;
    }

    // Get forecast for this city/date
    const rawForecast = await getForecast(event.city, event.targetDate);
    if (!rawForecast) {
      logger.debug('[evaluate][skip] No forecast available', { city: event.city, targetDate: event.targetDate });
      continue;
    }

    // Apply calibration
    const forecast = calibrateForecast(rawForecast) as CalibratedForecast;

    // Calculate probabilities for all buckets
    const buckets = event.markets.map(m => m.bucket);
    const probabilities = calculateTemperatureProbabilities(
      forecast.calibratedMax,
      forecast.calibratedSigma,
      cityConfig.unit,
      buckets
    );

    // Evaluate each market for trading opportunities
    for (let i = 0; i < event.markets.length; i++) {
      const market = event.markets[i];
      const forecastProbability = probabilities[i];

      // Try W1 strategy (Oracle Arbitrage)
      const w1Signal = evaluateW1(
        market,
        forecast,
        forecastProbability,
        event.city,
        event.targetDate
      );
      if (w1Signal) signals.push(w1Signal);

      // Try W2 strategy (Settlement Picking)
      const w2Signal = evaluateW2(
        market,
        forecast,
        forecastProbability,
        event.city,
        event.targetDate
      );
      if (w2Signal) signals.push(w2Signal);
    }

    // BUY_YES evaluation (Phase 2 — shadow + simulation execution)
    const buyYesShadows = evaluateBuyYesShadow(
      event.markets, forecast, probabilities, event.city, event.targetDate
    );
    if (buyYesShadows.length > 0) {
      for (const shadow of buyYesShadows) {
        const shadowSignalId = randomUUID();

        logger.info('[buy-yes][signal] BUY_YES signal generated', {
          city: shadow.city, targetDate: shadow.targetDate,
          bucket: shadow.bucket, yesPrice: shadow.yesPrice.toFixed(3),
          forecastProb: shadow.forecastProb.toFixed(4),
          edgeCents: shadow.edgeCents.toFixed(1),
          kelly: shadow.kellyFraction.toFixed(4),
          size: shadow.hypotheticalSize.toFixed(2),
          breakEvenWR: (shadow.breakEvenWR * 100).toFixed(1) + '%',
          potentialWin: shadow.potentialPnlWin.toFixed(2),
          potentialLoss: shadow.potentialPnlLoss.toFixed(2),
        });

        // Still persist to shadow_signals table for GO/NO-GO tracking
        try {
          insertShadowSignal({
            signalId: shadowSignalId,
            marketId: shadow.marketId,
            city: shadow.city,
            targetDate: shadow.targetDate,
            bucketLabel: shadow.bucket,
            targetTemp: shadow.targetTemp,
            unit: shadow.unit,
            strategy: 'W3',
            side: 'BUY_YES',
            yesPrice: shadow.yesPrice,
            forecastProb: shadow.forecastProb,
            edgeCents: shadow.edgeCents,
            kellyFraction: shadow.kellyFraction,
            hypotheticalSize: shadow.hypotheticalSize,
            hypotheticalCost: shadow.hypotheticalCost,
            forecastMax: shadow.forecastMax,
            forecastSigma: shadow.forecastSigma,
            dataSource: shadow.dataSource,
            yesBestAsk: shadow.yesBestAsk,
            yesBestBid: shadow.yesBestBid,
            yesSpreadCents: shadow.yesSpreadCents,
            yesDepthDollars: shadow.yesDepthDollars,
          });
        } catch (err) {
          logger.debug('[buy-yes][shadow] Failed to persist shadow signal', {
            error: (err as Error).message, city: shadow.city, bucket: shadow.bucket,
          });
        }

        // W3 BUY_YES: Shadow only — do NOT push into execution pipeline
        // Disabled 2026-04-02: 0/55 WR, -$275.05 loss. See BUY_YES_POSTMORTEM_20260402.md
        // Root cause: YES <= $0.15 filter + forecastProb >= 10% are mutually exclusive,
        // resulting in only extreme tail buckets being selected (0% hit rate).
      }
      shadowSignalCount += buyYesShadows.length;
    }
  }

  if (skippedSettled > 0) {
    logger.info('[evaluate][filter] Skipped past-settlement events', {
      skipped: skippedSettled, evaluated: events.length - skippedSettled,
      minHoursRequired: minHoursBeforeSettlement,
    });
  }

  logger.info('[WeatherEngine] Generated trading signals', {
    count: signals.length, shadowBuyYes: shadowSignalCount,
  });

  // Async: fetch YES-side liquidity for shadow signals (non-blocking)
  if (shadowSignalCount > 0) {
    checkYesLiquidity().catch(err => {
      logger.debug('[buy-yes][liquidity] Liquidity check failed', { error: (err as Error).message });
    });
  }

  return signals;
}

/**
 * Execute: Run risk checks and execute approved signals
 */
export async function execute(signals: TradingSignal[]): Promise<TradeRecord[]> {
  logger.info('[WeatherEngine] Executing trading signals...');
  const trades: TradeRecord[] = [];

  // Hoist open positions query outside loop for performance (avoid 50-100 DB queries per cycle).
  // Track new positions added during this execution batch for accurate concentration checks.
  const openPositionsAtStart = getOpenPositions();
  const newTargetDates: string[] = [];

  // P0 fix: Track existing and newly-opened positions to prevent duplicate positions
  // Key = marketId:side — only one position per market per direction
  const existingPositionKeys = new Set(
    openPositionsAtStart.map(p => `${p.marketId}:${p.side}`)
  );

  for (const signal of signals) {
    // P0: Duplicate position guard — skip if already holding same market+side
    const positionKey = `${signal.marketId}:${signal.side}`;
    if (existingPositionKeys.has(positionKey)) {
      logger.debug('[execute][skip][duplicate] Already have open position', {
        city: signal.city, bucket: signal.bucket.label, side: signal.side,
        marketId: signal.marketId,
      });
      markSignalRejected(signal.signalId, 'Duplicate: position already open for this market+side');
      continue;
    }
    // Refresh portfolio snapshot EACH iteration to reflect capital used by prior trades
    const portfolio = getPortfolioSnapshot();

    // Capital guard: stop if no capital available
    if (portfolio.availableCapital < config.sizing.minOrderSize) {
      logger.info('[execute][stop] No capital available, stopping execution', {
        availableCapital: portfolio.availableCapital.toFixed(2),
        minOrderSize: config.sizing.minOrderSize,
        tradesExecuted: trades.length,
        remainingSignals: signals.length - signals.indexOf(signal),
      });
      break;
    }

    // Deployment ratio guard: stop if >95% deployed
    const deploymentRatio = portfolio.deployedCapital / portfolio.totalCapital;
    if (deploymentRatio > 0.95) {
      logger.info('[execute][stop] Deployment ratio exceeded 95%, stopping', {
        deployedCapital: portfolio.deployedCapital.toFixed(2),
        totalCapital: portfolio.totalCapital.toFixed(2),
        deploymentRatio: (deploymentRatio * 100).toFixed(1) + '%',
      });
      break;
    }

    // Position count guard: respect total limit (legacy + new)
    if (portfolio.openPositions >= config.risk.maxConcurrentPositions) {
      logger.info('[execute][stop] Position limit reached', {
        openPositions: portfolio.openPositions,
        maxPositions: config.risk.maxConcurrentPositions,
      });
      break;
    }

    // --- P3: Date Concentration Limit ---
    // Max 50% of open positions on any single target date (60% if <3 active dates)
    // Uses projected ratio (after adding this position) to avoid off-by-one
    const allDates = [
      ...openPositionsAtStart.map(p => p.targetDate),
      ...newTargetDates,
    ];
    const totalPositions = allDates.length;
    if (totalPositions > 0) {
      const dateCount = allDates.filter(d => d === signal.targetDate).length;
      const uniqueDates = new Set(allDates).size;
      const maxConcentration = totalPositions < 20 ? 0.80 : (uniqueDates < 3 ? 0.60 : 0.50);
      // Projected concentration AFTER adding this position
      const projectedConcentration = (dateCount + 1) / (totalPositions + 1);

      if (projectedConcentration >= maxConcentration) {
        logger.info('[execute][reject][date-concentration] Date concentration limit exceeded', {
          signalId: signal.signalId.slice(0, 8), strategy: signal.strategy,
          city: signal.city, targetDate: signal.targetDate,
          dateCount, totalPositions,
          projectedConcentration: (projectedConcentration * 100).toFixed(1) + '%',
          maxConcentration: (maxConcentration * 100).toFixed(0) + '%',
          uniqueDates,
        });
        continue;
      }
    }

    // Save signal to database
    insertSignal(signal);

    // Run risk checks
    const riskCheck = checkRisk(signal);
    if (!riskCheck.passed) {
      logger.info('[risk][reject] Signal failed risk check', {
        signalId: signal.signalId.slice(0, 8), strategy: signal.strategy,
        city: signal.city, bucket: signal.bucket.label, reason: riskCheck.reason,
      });
      markSignalRejected(signal.signalId, riskCheck.reason || 'Unknown risk check failure');
      continue;
    }

    // Calculate position size using Kelly criterion
    // For BUY_YES: use YES price; for BUY_NO: use NO price
    const marketPrice = signal.side === 'BUY_YES' ? signal.marketYesPrice : signal.marketNoPrice;
    const kellyResult = calculateKellySize({
      edge: signal.edgeCents,
      marketPrice,
      bankroll: portfolio.availableCapital,
      kellyMultiplier: config.sizing.kellyMultiplier,
      maxPositionPct: config.sizing.maxPositionPct,
      minOrderSize: config.sizing.minOrderSize,
    });

    // P0-1: Hard dollar cap per position — controls max single-trade loss
    if (kellyResult.size > config.sizing.maxPositionCost) {
      kellyResult.size = config.sizing.maxPositionCost;
      kellyResult.limitReason = `Capped at $${config.sizing.maxPositionCost} max position cost`;
    }

    if (kellyResult.size === 0) {
      logger.info('[kelly][reject] Position size below minimum', {
        signalId: signal.signalId.slice(0, 8), strategy: signal.strategy,
        city: signal.city, reason: kellyResult.limitReason,
        kellyFraction: kellyResult.kellyFraction.toFixed(4),
        bankroll: portfolio.availableCapital.toFixed(2),
      });
      markSignalRejected(signal.signalId, kellyResult.limitReason || 'Position size below minimum');
      continue;
    }

    // --- Extreme Bucket Guard Rule 3 (P2): Large bets need wider sigma margin ---
    // cost > maxPositionCost AND sigma_distance < 3.5 → reject
    if (kellyResult.size > config.sizing.maxPositionCost) {
      const bucketTemp = signal.bucket.type === 'lower_bound' ? signal.bucket.high
        : signal.bucket.type === 'range' ? (signal.bucket.low + signal.bucket.high) / 2
        : signal.bucket.low;
      const sigmaDistExec = Math.abs(signal.forecastMax - bucketTemp) / signal.forecastSigma;
      if (sigmaDistExec < 3.5) {
        logger.info('[execute][reject][extreme-bucket] Large position too close to forecast', {
          signalId: signal.signalId.slice(0, 8), strategy: signal.strategy,
          city: signal.city, bucket: signal.bucket.label,
          kellySize: kellyResult.size.toFixed(2), sigmaDistance: sigmaDistExec.toFixed(1),
          thresholdSize: config.sizing.maxPositionCost, thresholdSigma: 3.5,
        });
        markSignalRejected(signal.signalId, `Extreme bucket guard: $${kellyResult.size.toFixed(2)} position at ${sigmaDistExec.toFixed(1)} sigma`);
        continue;
      }
    }

    // Enforce minimum position size floor (strategy compliance)
    // Polymarket has a $5 minimum order, and we enforce this to avoid dust positions
    if (kellyResult.size < config.sizing.minPositionSize) {
      logger.info('[execute][reject] Position below minimum size floor', {
        signalId: signal.signalId.slice(0, 8), strategy: signal.strategy,
        city: signal.city, bucket: signal.bucket.label,
        kellySize: kellyResult.size.toFixed(2),
        minPositionSize: config.sizing.minPositionSize,
        bankroll: portfolio.availableCapital.toFixed(2),
      });
      markSignalRejected(signal.signalId, `Below $${config.sizing.minPositionSize} minimum position size ($${kellyResult.size.toFixed(2)})`);
      continue;
    }

    // Market quality check: verify order book before execution
    // Uses real CLOB data to ensure the market is liquid enough to trade
    const noTokenId = signal.marketId; // In production this would be the actual NO token ID
    const orderBook = await getOrderBook(noTokenId);
    if (orderBook) {
      const spread = (orderBook.asks.length > 0 && orderBook.bids.length > 0)
        ? orderBook.asks[0].price - orderBook.bids[0].price
        : null;
      const bestBid = orderBook.bids.length > 0 ? orderBook.bids[0].price : 0;
      const bestAsk = orderBook.asks.length > 0 ? orderBook.asks[0].price : 1;
      const bidDepth = orderBook.bids.reduce((s, b) => s + b.size * b.price, 0);
      const askDepth = orderBook.asks.reduce((s, a) => s + a.size * a.price, 0);

      const marketCheck = checkMarketQuality(
        spread, bestBid, bestAsk, bidDepth, askDepth,
        kellyResult.size, signal
      );

      if (!marketCheck.passed) {
        logger.info('[risk][market-quality][reject] Market quality insufficient', {
          signalId: signal.signalId.slice(0, 8), strategy: signal.strategy,
          city: signal.city, bucket: signal.bucket.label,
          reason: marketCheck.reason,
          spread: spread !== null ? (spread * 100).toFixed(1) + 'c' : 'n/a',
          bidDepth: bidDepth.toFixed(0), askDepth: askDepth.toFixed(0),
        });
        markSignalRejected(signal.signalId, marketCheck.reason || 'Market quality check failed');
        continue;
      }
    }
    // If order book fetch fails, still allow trade (simulation mode, or API issue)

    // Execute order
    try {
      let fillResult;

      if (isSimulationMode()) {
        // Simulation mode — use YES price for BUY_YES, NO price for BUY_NO
        const execPrice = signal.side === 'BUY_YES' ? signal.marketYesPrice : signal.marketNoPrice;
        fillResult = simulateOrder(signal.side, execPrice, kellyResult.size);
        logger.info('[trade][execute] Order filled', {
          mode: 'simulation', strategy: signal.strategy, side: signal.side,
          city: signal.city, targetDate: signal.targetDate, bucket: signal.bucket.label,
          price: fillResult.price.toFixed(3), size: fillResult.size.toFixed(2),
          shares: fillResult.shares.toFixed(2), fee: fillResult.fee.toFixed(3),
          edgeCents: signal.edgeCents.toFixed(2), confidence: signal.confidence.toFixed(3),
          kellyFraction: kellyResult.kellyFraction.toFixed(4),
          forecastMax: signal.forecastMax.toFixed(1), sigma: signal.forecastSigma.toFixed(2),
          source: signal.dataSource,
        });
      } else {
        // Live trading not yet implemented
        throw new Error('Live trading not yet implemented');
      }

      // Create trade record
      const tradeId = randomUUID();
      // Use boundary temp for lower_bound buckets (bucket.low is -Infinity)
      const targetTemp = signal.bucket.type === 'lower_bound' ? signal.bucket.high : signal.bucket.low;

      const trade: TradeRecord = {
        tradeId,
        signalId: signal.signalId,
        marketId: signal.marketId,
        conditionId: undefined,
        tokenId: undefined,
        city: signal.city,
        targetDate: signal.targetDate,
        targetTemp,
        bucketLabel: signal.bucket.label,
        unit: signal.bucket.unit,
        side: signal.side,
        strategy: signal.strategy,
        price: fillResult.price,
        size: fillResult.size,
        shares: fillResult.shares,
        fee: fillResult.fee,
        status: 'open',
        pnl: 0,
        forecastMax: signal.forecastMax,
        forecastSigma: signal.forecastSigma,
        forecastProbability: signal.forecastProbability,
        edgeCents: signal.edgeCents,
        confidence: signal.confidence,
        dataSource: signal.dataSource,
        createdAt: new Date().toISOString(),
      };

      insertTrade(trade);
      trades.push(trade);

      // Create position record
      const positionId = randomUUID();
      const position: Position = {
        positionId,
        marketId: signal.marketId,
        city: signal.city,
        targetDate: signal.targetDate,
        targetTemp,
        bucketLabel: signal.bucket.label,
        side: signal.side,
        strategy: signal.strategy,
        shares: fillResult.shares,
        avgEntryPrice: fillResult.price,
        totalCost: fillResult.size + fillResult.fee,
        status: 'open',
        openedAt: new Date().toISOString(),
        expiresAt: new Date(signal.targetDate + 'T12:00:00Z').toISOString(),
      };

      insertPosition(position);

      // Track new position's target date for concentration checks
      newTargetDates.push(signal.targetDate);

      // P0 fix: Track newly opened position to prevent duplicates within same batch
      existingPositionKeys.add(positionKey);

      // Mark signal as executed
      markSignalExecuted(signal.signalId);

    } catch (error) {
      logger.error('[WeatherEngine] Failed to execute signal', { signalId: signal.signalId, error: (error as Error).message });
      markSignalRejected(signal.signalId, `Execution error: ${error}`);
    }
  }

  logger.info('[WeatherEngine] Executed trades', { count: trades.length });
  return trades;
}

/**
 * Run one complete trading cycle: settle → scan → evaluate → execute
 */
export async function runCycle(): Promise<void> {
  logger.info('[WeatherEngine] ===== Starting trading cycle =====');
  const startTime = Date.now();

  try {
    // Step -1: Capital reconciliation guard
    const preSnapshot = getPortfolioSnapshot();
    const expectedTotal = preSnapshot.totalCapital + preSnapshot.totalPnl;
    const actualTotal = preSnapshot.deployedCapital + preSnapshot.availableCapital;
    const drift = Math.abs(expectedTotal - actualTotal);
    if (drift > 1.0) {
      logger.warn('[cycle][reconciliation] Capital drift detected', {
        expected: expectedTotal.toFixed(2),
        actual: actualTotal.toFixed(2),
        drift: drift.toFixed(2),
        deployed: preSnapshot.deployedCapital.toFixed(2),
        available: preSnapshot.availableCapital.toFixed(2),
        totalPnl: preSnapshot.totalPnl.toFixed(2),
      });
    }

    // Step 0: Settle expired positions first (frees capacity and capital)
    const settlement = await settleExpiredPositions();
    if (settlement.settled > 0) {
      logger.info('[cycle] Settled expired positions', {
        settled: settlement.settled, wins: settlement.wins,
        losses: settlement.losses, pnl: settlement.totalPnl.toFixed(2),
      });
    }

    // Step 1: Scan for weather events
    const events = await scan();

    // Step 1.5: Snapshot all market prices for backtesting (non-fatal)
    const cycleId = randomUUID();
    const cycleStartedAt = new Date().toISOString();
    try {
      insertScanCycle(cycleId, cycleStartedAt);
      const snapshotCount = insertMarketSnapshotBatch(cycleId, cycleStartedAt, events);
      logger.debug('[cycle][snapshots] Market snapshots saved', {
        cycleId: cycleId.slice(0, 8), events: events.length, markets: snapshotCount,
      });
    } catch (snapErr) {
      logger.warn('[cycle][snapshots] Snapshot insert failed (non-fatal)', {
        error: (snapErr as Error).message,
      });
    }

    // Step 2: Always monitor open positions (price tracking, alerts, forecast refresh)
    const positions = getOpenPositions();
    const monitorResult = positions.length > 0
      ? await monitorPositions(events)
      : { monitored: 0, priceUpdated: 0, forecastRefreshed: 0, alerts: 0, totalUnrealizedPnl: 0 };

    // Step 3: If capacity available, evaluate and execute new trades
    let signals: TradingSignal[] = [];
    let trades: TradeRecord[] = [];

    if (positions.length < config.risk.maxConcurrentPositions) {
      signals = await evaluate(events);
      trades = await execute(signals);
    }

    // Step 3.5: Periodic data retention purge (~once per day, non-fatal)
    if (Math.random() < (1 / 288)) {
      try {
        const retentionDays = parseInt(process.env.SNAPSHOT_RETENTION_DAYS || '30', 10);
        const purged = purgeOldMarketSnapshots(retentionDays);
        if (purged > 0) {
          logger.info('[cycle][retention] Purged old market snapshots', { purged, retentionDays });
        }
      } catch (purgeErr) {
        logger.warn('[cycle][retention] Purge failed (non-fatal)', { error: (purgeErr as Error).message });
      }
    }

    // Step 4: Cycle summary (always logged)
    const duration = ((Date.now() - startTime) / 1000).toFixed(1);
    const snapshot = getPortfolioSnapshot();
    const atCapacity = positions.length >= config.risk.maxConcurrentPositions;
    logger.info('[cycle][summary] Cycle complete', {
      durationSeconds: duration, events: events.length,
      mode: atCapacity ? 'monitor' : 'trade',
      signals: signals.length, trades: trades.length,
      openPositions: snapshot.openPositions, maxPositions: config.risk.maxConcurrentPositions,
      priceUpdated: monitorResult.priceUpdated, alerts: monitorResult.alerts,
      unrealizedPnl: monitorResult.totalUnrealizedPnl.toFixed(2),
      capital: snapshot.totalCapital.toFixed(2),
      deployed: snapshot.deployedCapital.toFixed(2),
      available: snapshot.availableCapital.toFixed(2),
      totalPnl: snapshot.totalPnl.toFixed(2), winRate: snapshot.winRate.toFixed(1),
    });
  } catch (error) {
    logger.error('[WeatherEngine] Cycle error', { error: (error as Error).message });
  }
}

/**
 * Start the trading engine with periodic scanning
 */
export function startEngine(): void {
  if (engineRunning) {
    logger.info('[WeatherEngine] Engine already running');
    return;
  }

  logger.info('[WeatherEngine] Starting engine', { scanIntervalSeconds: config.scanIntervalMs / 1000 });
  engineRunning = true;

  // Run first cycle immediately
  runCycle();

  // Schedule periodic cycles
  scanInterval = setInterval(() => {
    runCycle();
  }, config.scanIntervalMs);
}

/**
 * Stop the trading engine
 */
export function stopEngine(): void {
  if (!engineRunning) {
    logger.info('[WeatherEngine] Engine not running');
    return;
  }

  logger.info('[WeatherEngine] Stopping engine');
  engineRunning = false;

  if (scanInterval) {
    clearInterval(scanInterval);
    scanInterval = null;
  }
}

/**
 * Check if engine is running
 */
export function isEngineRunning(): boolean {
  return engineRunning;
}

// ============================================================
// Strategy Evaluation Functions
// ============================================================

/**
 * Evaluate W1 strategy (Oracle Arbitrage)
 */
function evaluateW1(
  market: WeatherMarket,
  forecast: CalibratedForecast,
  forecastProbability: number,
  city: string,
  targetDate: string
): TradingSignal | null {
  const unit = market.bucket.unit;
  const noPrice = market.noPrice;

  // W1 criteria checks
  const minNoPrice = unit === 'C' ? config.w1.minNoPriceC : config.w1.minNoPriceF;
  const ctx = { strategy: 'W1', city, bucket: market.bucket.label, noPrice: noPrice.toFixed(3) };

  // Check NO price range
  if (noPrice < minNoPrice || noPrice > config.w1.maxNoPrice) {
    logger.debug('[w1][skip] NO price out of range', { ...ctx, minNoPrice, maxNoPrice: config.w1.maxNoPrice });
    return null;
  }

  // Calculate edge
  const edgeCents = calculateEdge(forecastProbability, noPrice);

  // Check minimum edge
  if (edgeCents < config.w1.minEdgeCents) {
    logger.debug('[w1][skip] Edge too low', { ...ctx, edgeCents: edgeCents.toFixed(2), minEdge: config.w1.minEdgeCents, forecastProb: forecastProbability.toFixed(4) });
    return null;
  }

  // Calculate confidence (based on forecast sigma and edge)
  const maxSigma = unit === 'C' ? config.risk.maxForecastSigmaC : config.risk.maxForecastSigmaF;
  const sigmaConfidence = 1 - (forecast.calibratedSigma / maxSigma);
  const edgeConfidence = Math.min(edgeCents / 10, 1);
  const confidence = (sigmaConfidence * 0.6 + edgeConfidence * 0.4);

  // Check minimum confidence
  if (confidence < config.w1.minConfidence) {
    logger.debug('[w1][skip] Confidence too low', { ...ctx, confidence: confidence.toFixed(3), minConfidence: config.w1.minConfidence, sigma: forecast.calibratedSigma.toFixed(2), edgeCents: edgeCents.toFixed(2) });
    return null;
  }

  // --- Extreme Bucket Guard (P2) ---
  // BUY_NO is "small win, large loss" (loss:win ratio 4:1 to 24:1).
  // Filter out bets where tail risk is unacceptable.
  // Use boundary temp: lower_bound uses high, upper_bound uses low, others use low
  const bucketTemp = market.bucket.type === 'lower_bound' ? market.bucket.high
    : market.bucket.type === 'range' ? (market.bucket.low + market.bucket.high) / 2
    : market.bucket.low;
  const sigmaDistance = Math.abs(forecast.calibratedMax - bucketTemp) / forecast.calibratedSigma;

  // Rule 1: forecastProb too high — tail risk unacceptable for BUY_NO
  const maxProbBuyNo = config.risk.maxForecastProbBuyNo;
  if (forecastProbability > maxProbBuyNo) {
    logger.info('[w1][reject][extreme-bucket] Forecast probability too high for BUY_NO', {
      ...ctx, targetDate, forecastProb: forecastProbability.toFixed(4),
      threshold: maxProbBuyNo, sigmaDistance: sigmaDistance.toFixed(1),
    });
    return null;
  }

  // Rule 2: expensive NO + close to forecast — high cost, high risk
  if (noPrice > config.w1.maxNoPrice && sigmaDistance < 4) {
    logger.info('[w1][reject][extreme-bucket] NO price too high for sigma distance', {
      ...ctx, targetDate, noPrice: noPrice.toFixed(3), sigmaDistance: sigmaDistance.toFixed(1),
      thresholdPrice: 0.92, thresholdSigma: 4,
    });
    return null;
  }

  logger.info('[w1][signal] Signal generated', {
    ...ctx, targetDate, edgeCents: edgeCents.toFixed(2), confidence: confidence.toFixed(3),
    forecastMax: forecast.calibratedMax.toFixed(1), sigma: forecast.calibratedSigma.toFixed(2),
    forecastProb: forecastProbability.toFixed(4), source: forecast.source,
  });

  // Calculate implied NO probability
  const impliedNoProbability = noPrice;

  // Calculate Kelly fraction for sizing (will be done later in execute)
  const forecastImpliedNo = 1 - forecastProbability;
  const kellyFraction = (edgeCents / 100) / (1 - noPrice);

  // Generate signal
  const signal: TradingSignal = {
    signalId: randomUUID(),
    marketId: market.marketId,
    city,
    targetDate,
    bucket: market.bucket,
    strategy: 'W1',
    side: 'BUY_NO',
    forecastMax: forecast.calibratedMax,
    forecastSigma: forecast.calibratedSigma,
    forecastProbability,
    marketNoPrice: noPrice,
    marketYesPrice: market.yesPrice,
    impliedNoProbability,
    edgeCents,
    kellyFraction,
    recommendedSize: 0, // Will be calculated in execute()
    confidence,
    dataSource: forecast.source,
    createdAt: new Date().toISOString(),
  };

  return signal;
}

/**
 * Evaluate W2 strategy (Settlement Picking)
 */
function evaluateW2(
  market: WeatherMarket,
  forecast: CalibratedForecast,
  forecastProbability: number,
  city: string,
  targetDate: string
): TradingSignal | null {
  const unit = market.bucket.unit;
  const noPrice = market.noPrice;

  // W2 criteria checks
  const noThreshold = unit === 'C' ? config.w2.noThresholdC : config.w2.noThresholdF;
  const ctx = { strategy: 'W2', city, bucket: market.bucket.label, noPrice: noPrice.toFixed(3) };

  // Check NO price is high enough
  if (noPrice < noThreshold) {
    logger.debug('[w2][skip] NO price below threshold', { ...ctx, noThreshold });
    return null;
  }

  // Check forecast probability is low (we think YES is unlikely)
  if (forecastProbability > config.w2.maxForecastProbability) {
    logger.debug('[w2][skip] Forecast prob too high', { ...ctx, forecastProb: forecastProbability.toFixed(4), maxProb: config.w2.maxForecastProbability });
    return null;
  }

  // Calculate distance from forecast to bucket
  const bucket = market.bucket;
  let distance: number;

  if (bucket.type === 'single') {
    distance = Math.abs(forecast.calibratedMax - bucket.low);
  } else if (bucket.type === 'range') {
    const mid = (bucket.low + bucket.high) / 2;
    distance = Math.abs(forecast.calibratedMax - mid);
  } else if (bucket.type === 'lower_bound') {
    distance = Math.max(0, forecast.calibratedMax - bucket.high);
  } else {
    distance = Math.max(0, bucket.low - forecast.calibratedMax);
  }

  // Check minimum distance
  const minDistance = unit === 'C' ? config.w2.minDistanceC : config.w2.minDistanceF;
  if (distance < minDistance) {
    logger.debug('[w2][skip] Too close to forecast', { ...ctx, distance: distance.toFixed(1), minDistance, forecastMax: forecast.calibratedMax.toFixed(1) });
    return null;
  }

  // Calculate hours before settlement
  const settlementTime = new Date(targetDate + 'T12:00:00Z').getTime();
  const now = Date.now();
  const hoursBeforeSettlement = (settlementTime - now) / (1000 * 60 * 60);

  // Check we're close to settlement (< 24h)
  if (hoursBeforeSettlement > config.w2.maxHoursBeforeSettlement) {
    logger.debug('[w2][skip] Too far from settlement', { ...ctx, hoursBeforeSettlement: hoursBeforeSettlement.toFixed(1), maxHours: config.w2.maxHoursBeforeSettlement });
    return null;
  }

  // Calculate edge
  const edgeCents = calculateEdge(forecastProbability, noPrice);

  // Check edge meets minimum (skip low/negative-edge signals)
  if (edgeCents < config.w2.minEdgeCents) {
    logger.debug('[w2][skip] Edge below minimum', { ...ctx, edgeCents: edgeCents.toFixed(2), minEdge: config.w2.minEdgeCents });
    return null;
  }

  // --- Extreme Bucket Guard (P2) ---
  // Use absolute distance to bucket boundary (not clamped distance) for sigma calculation.
  // For lower_bound, use bucket.high; for upper_bound, use bucket.low; for range, use midpoint.
  const w2BucketTemp = bucket.type === 'lower_bound' ? bucket.high
    : bucket.type === 'range' ? (bucket.low + bucket.high) / 2
    : bucket.low;
  const sigmaDistance = Math.abs(forecast.calibratedMax - w2BucketTemp) / forecast.calibratedSigma;

  // Rule 1: forecastProb too high — tail risk unacceptable for BUY_NO
  const w2MaxProbBuyNo = config.risk.maxForecastProbBuyNo;
  if (forecastProbability > w2MaxProbBuyNo) {
    logger.info('[w2][reject][extreme-bucket] Forecast probability too high for BUY_NO', {
      ...ctx, targetDate, forecastProb: forecastProbability.toFixed(4),
      threshold: w2MaxProbBuyNo, sigmaDistance: sigmaDistance.toFixed(1),
    });
    return null;
  }

  // Rule 2: expensive NO + close to forecast — high cost, high risk
  if (noPrice > config.w1.maxNoPrice && sigmaDistance < 4) {
    logger.info('[w2][reject][extreme-bucket] NO price too high for sigma distance', {
      ...ctx, targetDate, noPrice: noPrice.toFixed(3), sigmaDistance: sigmaDistance.toFixed(1),
      thresholdPrice: 0.92, thresholdSigma: 4,
    });
    return null;
  }

  // Calculate confidence
  const maxDistance = unit === 'C' ? 10.0 : 18.0;
  const distanceConfidence = Math.min(distance / maxDistance, 1);
  const timeConfidence = 1 - (hoursBeforeSettlement / config.w2.maxHoursBeforeSettlement);
  const confidence = distanceConfidence * 0.7 + timeConfidence * 0.3;

  logger.info('[w2][signal] Signal generated', {
    ...ctx, targetDate, edgeCents: edgeCents.toFixed(2), confidence: confidence.toFixed(3),
    distance: distance.toFixed(1), hoursBeforeSettlement: hoursBeforeSettlement.toFixed(1),
    forecastMax: forecast.calibratedMax.toFixed(1), forecastProb: forecastProbability.toFixed(4),
    source: forecast.source,
  });

  // Calculate Kelly fraction
  const kellyFraction = (edgeCents / 100) / (1 - noPrice);

  // Generate signal
  const signal: TradingSignal = {
    signalId: randomUUID(),
    marketId: market.marketId,
    city,
    targetDate,
    bucket: market.bucket,
    strategy: 'W2',
    side: 'BUY_NO',
    forecastMax: forecast.calibratedMax,
    forecastSigma: forecast.calibratedSigma,
    forecastProbability,
    marketNoPrice: noPrice,
    marketYesPrice: market.yesPrice,
    impliedNoProbability: noPrice,
    edgeCents,
    kellyFraction,
    recommendedSize: 0, // Will be calculated in execute()
    confidence,
    dataSource: forecast.source,
    createdAt: new Date().toISOString(),
  };

  return signal;
}

// ============================================================
// BUY_YES Liquidity Check (Phase 1)
// Fetches YES token order books for recent shadow signals to assess
// market depth and spread. Updates shadow_signals table with results.
// ============================================================

async function checkYesLiquidity(): Promise<void> {
  const { getShadowSignals, getDb } = await import('../database');
  const db = getDb();

  // Get recent shadow signals without liquidity data (last 50)
  const rows = db.prepare(`
    SELECT signal_id, market_id FROM shadow_signals
    WHERE yes_best_ask IS NULL
    ORDER BY created_at DESC
    LIMIT 50
  `).all() as Array<{ signal_id: string; market_id: string }>;

  if (rows.length === 0) return;

  // Batch: unique market IDs to avoid duplicate fetches
  const marketIds = [...new Set(rows.map(r => r.market_id))];
  let checked = 0;

  for (const marketId of marketIds.slice(0, 10)) { // Limit to 10 fetches per cycle
    try {
      // Fetch YES token order book
      // We need the yesTokenId — get it from the market data via Gamma
      // For now, use marketId as proxy (same as current BUY_NO approach)
      const book = await getOrderBook(marketId);
      if (!book) continue;

      const bestAsk = book.asks.length > 0 ? book.asks[0].price : null;
      const bestBid = book.bids.length > 0 ? book.bids[0].price : null;
      const spreadCents = (bestAsk != null && bestBid != null)
        ? (bestAsk - bestBid) * 100
        : null;

      // Calculate depth at $5 level (how many dollars of asks below $5 total cost)
      let depthDollars = 0;
      for (const ask of book.asks) {
        depthDollars += ask.price * ask.size;
        if (depthDollars >= 50) break; // Cap at $50
      }

      // Update all shadow signals with this marketId
      db.prepare(`
        UPDATE shadow_signals
        SET yes_best_ask = ?, yes_best_bid = ?,
            yes_spread_cents = ?, yes_depth_dollars = ?
        WHERE market_id = ? AND yes_best_ask IS NULL
      `).run(bestAsk, bestBid, spreadCents, depthDollars, marketId);

      checked++;

      if (bestAsk != null) {
        logger.debug('[buy-yes][liquidity] YES orderbook snapshot', {
          marketId: marketId.slice(0, 8),
          bestBid: bestBid?.toFixed(3), bestAsk: bestAsk.toFixed(3),
          spreadCents: spreadCents?.toFixed(1), depthDollars: depthDollars.toFixed(2),
        });
      }
    } catch (err) {
      // Non-critical, continue
    }
  }

  if (checked > 0) {
    logger.info('[buy-yes][liquidity] Checked YES orderbooks', { markets: checked });
  }
}

// ============================================================
// BUY_YES Shadow Evaluation (Phase 1 — record signals, no execution)
// Evaluates BUY_YES opportunities using 2-Bucket strategy.
// Persists signals to shadow_signals table for PM settlement validation.
// ============================================================

interface BuyYesShadowSignal {
  city: string;
  targetDate: string;
  bucket: string;
  marketId: string;
  targetTemp: number;
  unit: string;
  yesPrice: number;
  forecastProb: number;
  edgeCents: number;
  kellyFraction: number;
  hypotheticalSize: number;
  hypotheticalCost: number;
  forecastMax: number;
  forecastSigma: number;
  dataSource: string;
  potentialPnlWin: number;
  potentialPnlLoss: number;
  breakEvenWR: number;
  // Liquidity snapshot
  yesBestAsk?: number;
  yesBestBid?: number;
  yesSpreadCents?: number;
  yesDepthDollars?: number;
}

function evaluateBuyYesShadow(
  markets: WeatherMarket[],
  forecast: CalibratedForecast,
  probabilities: number[],
  city: string,
  targetDate: string,
): BuyYesShadowSignal[] {
  const maxYesPrice = config.w3.maxYesPrice;
  const minForecastProb = config.w3.minForecastProb;
  const minEdgeCents = config.w3.minEdgeCents;
  const maxBuckets = config.w3.maxBuckets;

  // Get available capital for Kelly sizing
  let availableCapital: number;
  try {
    const snapshot = getPortfolioSnapshot();
    availableCapital = snapshot.availableCapital;
  } catch {
    availableCapital = config.bankroll;
  }

  // Build candidate list: all buckets with their forecastProb
  const candidates: Array<{
    market: WeatherMarket;
    forecastProb: number;
    yesPrice: number;
    edgeCents: number;
  }> = [];

  for (let i = 0; i < markets.length; i++) {
    const market = markets[i];
    const forecastProb = probabilities[i];
    const yesPrice = market.yesPrice;

    // BUY_YES edge: forecastProb - yesPrice (positive = underpriced YES)
    const edgeCents = (forecastProb - yesPrice) * 100;

    // Filter: forecastProb >= 10%, yesPrice <= $0.15, edge >= 5c
    if (forecastProb < minForecastProb) continue;
    if (yesPrice > maxYesPrice) continue;
    if (edgeCents < minEdgeCents) continue;

    candidates.push({ market, forecastProb, yesPrice, edgeCents });
  }

  // Sort by forecastProb descending (highest probability first)
  candidates.sort((a, b) => b.forecastProb - a.forecastProb);

  // Take top N buckets (2-Bucket strategy)
  const selected = candidates.slice(0, maxBuckets);

  const shadows: BuyYesShadowSignal[] = [];

  for (const { market, forecastProb, yesPrice, edgeCents } of selected) {
    // Kelly sizing for BUY_YES
    const odds = (1 - yesPrice) / yesPrice;
    const kellyFraction = (forecastProb * odds - (1 - forecastProb)) / odds;
    const quarterKelly = Math.max(0, kellyFraction * 0.25);
    const hypotheticalSize = Math.min(
      quarterKelly * availableCapital,
      config.sizing.maxPositionCost  // $5 cap
    );
    const hypotheticalCost = hypotheticalSize;

    // Skip if Kelly says no bet
    if (hypotheticalSize < config.sizing.minOrderSize) continue;

    const shares = hypotheticalSize / yesPrice;
    const potentialPnlWin = shares * (1 - yesPrice);   // win: shares * $1 - cost
    const potentialPnlLoss = -hypotheticalCost;          // lose: full cost
    const breakEvenWR = yesPrice;

    // Use boundary temp for lower_bound buckets
    const targetTemp = market.bucket.type === 'lower_bound' ? market.bucket.high
      : market.bucket.type === 'range' ? market.bucket.low
      : market.bucket.low;

    shadows.push({
      city,
      targetDate,
      bucket: market.bucket.label,
      marketId: market.marketId,
      targetTemp,
      unit: market.bucket.unit,
      yesPrice,
      forecastProb,
      edgeCents,
      kellyFraction: quarterKelly,
      hypotheticalSize,
      hypotheticalCost,
      forecastMax: forecast.calibratedMax,
      forecastSigma: forecast.calibratedSigma,
      dataSource: forecast.source,
      potentialPnlWin,
      potentialPnlLoss,
      breakEvenWR,
    });
  }

  return shadows;
}

// ============================================================
// Export
// ============================================================

export default {
  scan,
  evaluate,
  execute,
  runCycle,
  startEngine,
  stopEngine,
  isEngineRunning,
};
