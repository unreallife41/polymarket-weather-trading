import { config } from '../config';
import { WeatherMarket, CalibratedForecast, TempUnit } from '../types';
import { calculateEdge } from '../math/probability';
import { calculateKellySize } from '../math/kelly';
import { IStrategy, StrategyEvaluation } from './BaseStrategy';

export class W2_SettlementPicking implements IStrategy {
  name = 'W2_SettlementPicking';

  evaluate(
    market: WeatherMarket,
    forecast: CalibratedForecast,
    forecastProbability: number,
    unit: TempUnit
  ): StrategyEvaluation {
    // Calculate distance between forecast and bucket midpoint
    const bucketMidpoint = (market.bucket.low + market.bucket.high) / 2;
    const distance = Math.abs(forecast.calibratedMax - bucketMidpoint);

    // Check unit-specific thresholds
    const noThreshold = unit === 'C' ? config.w2.noThresholdC : config.w2.noThresholdF;
    const minDistance = unit === 'C' ? config.w2.minDistanceC : config.w2.minDistanceF;

    // Validate trading conditions
    if (market.noPrice < noThreshold) {
      return {
        shouldTrade: false,
        reason: `NO price ${market.noPrice.toFixed(2)} below threshold ${noThreshold.toFixed(2)}`
      };
    }

    if (forecastProbability > config.w2.maxForecastProbability) {
      return {
        shouldTrade: false,
        reason: `Forecast probability ${forecastProbability.toFixed(4)} above maximum ${config.w2.maxForecastProbability.toFixed(4)}`
      };
    }

    if (distance < minDistance) {
      return {
        shouldTrade: false,
        reason: `Distance ${distance.toFixed(2)}${unit} below minimum ${minDistance.toFixed(2)}${unit}`
      };
    }

    // Calculate edge and sizing
    const edgeCents = calculateEdge(forecastProbability, market.noPrice);
    const confidence = 1 - forecastProbability;

    const kellySizing = calculateKellySize({
      edge: edgeCents,
      marketPrice: market.noPrice,
      bankroll: config.bankroll,
      kellyMultiplier: config.sizing.kellyMultiplier,
      maxPositionPct: config.sizing.maxPositionPct,
      minOrderSize: config.sizing.minOrderSize,
    });
    const kellyFraction = kellySizing.kellyFraction;
    const recommendedSize = kellySizing.size;

    // Build trading signal
    return {
      shouldTrade: true,
      signal: {
        marketId: market.marketId,
        city: market.city,
        targetDate: market.targetDate,
        bucket: market.bucket,
        strategy: 'W2',
        side: 'BUY_NO',
        forecastMax: forecast.calibratedMax,
        forecastSigma: forecast.calibratedSigma,
        forecastProbability,
        marketNoPrice: market.noPrice,
        marketYesPrice: market.yesPrice,
        impliedNoProbability: market.noPrice,
        edgeCents,
        kellyFraction,
        recommendedSize,
        confidence,
        dataSource: forecast.source
      }
    };
  }
}
