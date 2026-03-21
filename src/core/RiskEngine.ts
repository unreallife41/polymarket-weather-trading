// ============================================================
// 5-Layer Risk Management Engine
// All checks must pass before a trade executes
// ============================================================

import {
  RiskCheck,
  TradingSignal,
  Position,
  PortfolioSnapshot,
  TempUnit,
} from '../types';
import { config } from '../config';
import logger from '../utils/logger';
import {
  getOpenPositions,
  getPositionsByCity,
  getDailyPnl,
  getPortfolioSnapshot,
  getTradesByStrategy,
  getCityCalibration,
} from '../database';

// ============================================================
// Risk Check Functions
// ============================================================

/**
 * Run all risk checks on a trading signal
 * @param signal - Trading signal to validate
 * @returns RiskCheck result with pass/fail and reason
 */
export function checkRisk(signal: TradingSignal): RiskCheck {
  // Layer 1: Portfolio-level risk
  const portfolioCheck = checkPortfolioRisk(signal);
  if (!portfolioCheck.passed) return portfolioCheck;

  // Layer 2: City-level risk
  const cityCheck = checkCityRisk(signal);
  if (!cityCheck.passed) return cityCheck;

  // Layer 3: Forecast quality
  const forecastCheck = checkForecastQuality(signal);
  if (!forecastCheck.passed) return forecastCheck;

  // Layer 4: Boundary distance
  const boundaryCheck = checkBoundaryDistance(signal);
  if (!boundaryCheck.passed) return boundaryCheck;

  // Layer 5: Calibration quality (optional - pass if no data)
  const calibrationCheck = checkCalibrationQuality(signal);
  if (!calibrationCheck.passed) return calibrationCheck;

  // All checks passed
  logger.info('[risk][pass] All 5 layers passed', {
    strategy: signal.strategy, city: signal.city, bucket: signal.bucket.label,
  });
  return { passed: true };
}

/**
 * Layer 1: Portfolio-level risk checks
 */
function checkPortfolioRisk(signal: TradingSignal): RiskCheck {
  const portfolio = getPortfolioSnapshot();
  const openPositions = getOpenPositions();

  // Check 1: Total exposure limit
  if (portfolio.deployedCapital + signal.recommendedSize > config.risk.maxTotalExposure) {
    return {
      passed: false,
      reason: `Total exposure would exceed limit ($${config.risk.maxTotalExposure}). Current: $${portfolio.deployedCapital.toFixed(2)}, Adding: $${signal.recommendedSize.toFixed(2)}`,
    };
  }

  // Check 2: Daily loss limit
  const dailyPnl = getDailyPnl();
  if (dailyPnl < -config.risk.maxDailyLoss) {
    return {
      passed: false,
      reason: `Daily loss limit reached ($${config.risk.maxDailyLoss}). Current loss: $${Math.abs(dailyPnl).toFixed(2)}`,
    };
  }

  // Check 3: Maximum concurrent positions
  if (openPositions.length >= config.risk.maxConcurrentPositions) {
    return {
      passed: false,
      reason: `Maximum concurrent positions reached (${config.risk.maxConcurrentPositions}). Current: ${openPositions.length}`,
    };
  }

  return { passed: true };
}

/**
 * Layer 2: City-level risk checks
 */
function checkCityRisk(signal: TradingSignal): RiskCheck {
  const cityPositions = getPositionsByCity(signal.city);
  const openCityPositions = cityPositions.filter(p => p.status === 'open');

  // Check 1: Per-city position count limit
  if (openCityPositions.length >= config.risk.maxPositionsPerCity) {
    return {
      passed: false,
      reason: `City position limit reached for ${signal.city} (${openCityPositions.length}/${config.risk.maxPositionsPerCity})`,
    };
  }

  // Check 2: City exposure limit
  const cityExposure = openCityPositions.reduce((sum, p) => sum + p.totalCost, 0);

  if (cityExposure + signal.recommendedSize > config.risk.maxCityExposure) {
    return {
      passed: false,
      reason: `City exposure limit exceeded for ${signal.city} ($${config.risk.maxCityExposure}). Current: $${cityExposure.toFixed(2)}, Adding: $${signal.recommendedSize.toFixed(2)}`,
    };
  }

  // Check 3: Consecutive losses for this city
  const recentCityTrades = getTradesByStrategy(signal.strategy).filter(
    t => t.city === signal.city && (t.status === 'settled_win' || t.status === 'settled_loss')
  );

  // Sort by creation date descending to get most recent first
  recentCityTrades.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  let consecutiveLosses = 0;
  for (const trade of recentCityTrades) {
    if (trade.status === 'settled_loss') {
      consecutiveLosses++;
    } else {
      break; // Stop counting at first win
    }
  }

  if (consecutiveLosses >= config.risk.maxCityConsecutiveLosses) {
    return {
      passed: false,
      reason: `Too many consecutive losses for ${signal.city} (${consecutiveLosses}/${config.risk.maxCityConsecutiveLosses})`,
    };
  }

  return { passed: true };
}

/**
 * Layer 3: Forecast quality & market timing checks
 */
function checkForecastQuality(signal: TradingSignal): RiskCheck {
  const unit = signal.bucket.unit;

  // Check 1: Sigma (forecast uncertainty) limit
  const maxSigma = unit === 'C'
    ? config.risk.maxForecastSigmaC
    : config.risk.maxForecastSigmaF;

  if (signal.forecastSigma > maxSigma) {
    return {
      passed: false,
      reason: `Forecast uncertainty too high (σ=${signal.forecastSigma.toFixed(1)}°${unit}, max=${maxSigma}°${unit})`,
    };
  }

  // Check 2: Hard settlement floor (safety net only)
  // Polymarket markets typically halt ~1h before settlement.
  // The real liquidity/spread checks happen in execute() via order book.
  const settlementTime = new Date(signal.targetDate + 'T12:00:00Z').getTime();
  const now = Date.now();
  const hoursBeforeSettlement = (settlementTime - now) / (1000 * 60 * 60);

  if (hoursBeforeSettlement < config.risk.minHoursBeforeSettlement) {
    return {
      passed: false,
      reason: `Settlement imminent (${hoursBeforeSettlement.toFixed(1)}h remaining, floor=${config.risk.minHoursBeforeSettlement}h)`,
    };
  }

  return { passed: true };
}

/**
 * Layer 4: Boundary distance checks
 */
function checkBoundaryDistance(signal: TradingSignal): RiskCheck {
  const bucket = signal.bucket;
  const forecastMax = signal.forecastMax;
  const unit = bucket.unit;

  // Skip check for boundary buckets (lower_bound, upper_bound)
  if (bucket.type === 'lower_bound' || bucket.type === 'upper_bound') {
    return { passed: true };
  }

  // Calculate distance from forecast to bucket boundary
  let distance: number;

  if (bucket.type === 'single') {
    // Distance to nearest edge: min(|forecast - (temp-0.5)|, |forecast - (temp+0.5)|)
    const temp = bucket.low;
    distance = Math.min(
      Math.abs(forecastMax - (temp - 0.5)),
      Math.abs(forecastMax - (temp + 0.5))
    );
  } else {
    // bucket.type === 'range'
    // Distance to nearest edge
    const lowerEdge = bucket.low - 0.5;
    const upperEdge = bucket.high + 0.5;

    if (forecastMax < lowerEdge) {
      distance = lowerEdge - forecastMax;
    } else if (forecastMax > upperEdge) {
      distance = forecastMax - upperEdge;
    } else {
      // Forecast is inside the range - distance to nearest edge
      distance = Math.min(
        forecastMax - lowerEdge,
        upperEdge - forecastMax
      );
    }
  }

  // Check minimum boundary distance
  const minDistance = unit === 'C'
    ? config.risk.minBoundaryDistanceC
    : config.risk.minBoundaryDistanceF;

  if (distance < minDistance) {
    return {
      passed: false,
      reason: `Forecast too close to bucket boundary (${distance.toFixed(1)}°${unit}, min=${minDistance}°${unit})`,
    };
  }

  return { passed: true };
}

/**
 * Layer 5: Calibration quality checks (optional - pass if no data)
 */
function checkCalibrationQuality(signal: TradingSignal): RiskCheck {
  const calibration = getCityCalibration(signal.city, signal.dataSource);

  // If no calibration data exists yet, pass the check
  if (!calibration) {
    return { passed: true };
  }

  const unit = signal.bucket.unit;

  // Determine minimum sample count requirement
  const minSamples = signal.city.toLowerCase() === 'seoul'
    ? config.risk.minCalibrationSamplesSeoul
    : config.risk.minCalibrationSamples;

  // If we have some calibration data but not enough samples, still pass
  // (allow trading while building calibration history)
  if (calibration.sampleCount < minSamples) {
    return { passed: true };
  }

  // Check MAE (Mean Absolute Error) limit
  const maxMae = unit === 'C'
    ? config.risk.maxCalibrationMaeC
    : config.risk.maxCalibrationMaeF;

  if (calibration.rollingMae > maxMae) {
    return {
      passed: false,
      reason: `Calibration quality too poor for ${signal.city} (MAE=${calibration.rollingMae.toFixed(1)}°${unit}, max=${maxMae}°${unit}, n=${calibration.sampleCount})`,
    };
  }

  return { passed: true };
}

// ============================================================
// Market Quality Check (called in execute() with order book data)
// ============================================================

/**
 * Check market quality using real order book data.
 * Called in execute() before placing an order, using actual CLOB data.
 *
 * This is the data-driven replacement for arbitrary time cutoffs.
 * Instead of "too close to settlement", we check if the market is
 * actually liquid enough to trade.
 *
 * @param spread - Bid-ask spread in the order book
 * @param bestBid - Best bid price
 * @param bestAsk - Best ask price
 * @param bidDepth - Total bid-side liquidity in USD
 * @param askDepth - Total ask-side liquidity in USD
 * @param orderSize - Our intended order size in USD
 * @param signal - The trading signal for context logging
 */
export function checkMarketQuality(
  spread: number | null,
  bestBid: number,
  bestAsk: number,
  bidDepth: number,
  askDepth: number,
  orderSize: number,
  signal: TradingSignal
): RiskCheck {
  const ctx = { strategy: signal.strategy, city: signal.city, bucket: signal.bucket.label };

  // Check 1: Spread must be within threshold
  // Wide spread = high slippage cost, often sign of low liquidity near settlement
  if (spread !== null && spread > config.risk.maxSpreadCents / 100) {
    return {
      passed: false,
      reason: `Spread too wide (${(spread * 100).toFixed(1)}c > ${config.risk.maxSpreadCents}c max)`,
    };
  }

  // Check 2: Order book must have both sides
  if (bestBid === 0 || bestAsk >= 1) {
    return {
      passed: false,
      reason: 'Order book empty or one-sided (no valid bid/ask)',
    };
  }

  // Check 3: Sufficient depth on our side
  // For BUY_NO, we need ask-side depth; for BUY_YES, bid-side depth
  // We need at least 2x our order size available for reasonable fill
  const relevantDepth = signal.side === 'BUY_NO' ? askDepth : bidDepth;
  if (relevantDepth < config.risk.minBookDepth) {
    return {
      passed: false,
      reason: `Insufficient book depth ($${relevantDepth.toFixed(0)} < $${config.risk.minBookDepth} min)`,
    };
  }

  // Check 4: Our order shouldn't exceed a fraction of available depth
  // Prevent market impact from being too large
  if (relevantDepth > 0 && orderSize / relevantDepth > 0.25) {
    return {
      passed: false,
      reason: `Order too large relative to depth (${((orderSize / relevantDepth) * 100).toFixed(0)}% of book, max 25%)`,
    };
  }

  logger.debug('[risk][market-quality] Market quality check passed', {
    ...ctx,
    spread: spread !== null ? (spread * 100).toFixed(1) + 'c' : 'n/a',
    bidDepth: bidDepth.toFixed(0),
    askDepth: askDepth.toFixed(0),
    orderSize: orderSize.toFixed(2),
  });

  return { passed: true };
}

// ============================================================
// Portfolio Risk Summary
// ============================================================

/**
 * Get current portfolio risk metrics
 * Useful for monitoring and dashboard display
 */
export function getPortfolioRiskSummary(): {
  portfolio: PortfolioSnapshot;
  dailyPnl: number;
  openPositions: number;
  totalExposure: number;
  availableCapacity: number;
  utilizationPct: number;
  riskStatus: 'green' | 'yellow' | 'red';
} {
  const portfolio = getPortfolioSnapshot();
  const dailyPnl = getDailyPnl();
  const openPositions = getOpenPositions();

  const totalExposure = portfolio.deployedCapital;
  const availableCapacity = config.risk.maxTotalExposure - totalExposure;
  const utilizationPct = (totalExposure / config.risk.maxTotalExposure) * 100;

  // Determine risk status
  let riskStatus: 'green' | 'yellow' | 'red';
  if (
    dailyPnl < -config.risk.maxDailyLoss ||
    openPositions.length >= config.risk.maxConcurrentPositions ||
    utilizationPct >= 90
  ) {
    riskStatus = 'red';
  } else if (
    dailyPnl < -config.risk.maxDailyLoss * 0.7 ||
    openPositions.length >= config.risk.maxConcurrentPositions * 0.8 ||
    utilizationPct >= 70
  ) {
    riskStatus = 'yellow';
  } else {
    riskStatus = 'green';
  }

  return {
    portfolio,
    dailyPnl,
    openPositions: openPositions.length,
    totalExposure,
    availableCapacity,
    utilizationPct,
    riskStatus,
  };
}

// ============================================================
// Export
// ============================================================

export default {
  checkRisk,
  checkMarketQuality,
  getPortfolioRiskSummary,
};
