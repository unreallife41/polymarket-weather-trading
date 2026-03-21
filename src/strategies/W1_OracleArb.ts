import { config } from '../config';
import { WeatherMarket, CalibratedForecast, TempUnit } from '../types';
import { calculateEdge } from '../math/probability';
import { calculateKellySize } from '../math/kelly';
import { IStrategy, StrategyEvaluation } from './BaseStrategy';

export class W1_OracleArb implements IStrategy {
  name = 'W1_OracleArb';

  evaluate(
    market: WeatherMarket,
    forecast: CalibratedForecast,
    forecastProbability: number,
    unit: TempUnit
  ): StrategyEvaluation {
    // Calculate edge: difference between forecast NO probability and market NO price
    const edgeCents = calculateEdge(forecastProbability, market.noPrice);
    const confidence = 1 - forecastProbability;

    // Check unit-specific thresholds
    const minNoPrice = unit === 'C' ? config.w1.minNoPriceC : config.w1.minNoPriceF;

    // Validate trading conditions
    if (market.noPrice < minNoPrice) {
      return {
        shouldTrade: false,
        reason: `NO price ${market.noPrice.toFixed(2)} below minimum ${minNoPrice.toFixed(2)}`
      };
    }

    if (market.noPrice > config.w1.maxNoPrice) {
      return {
        shouldTrade: false,
        reason: `NO price ${market.noPrice.toFixed(2)} above maximum ${config.w1.maxNoPrice.toFixed(2)}`
      };
    }

    if (edgeCents < config.w1.minEdgeCents) {
      return {
        shouldTrade: false,
        reason: `Edge ${edgeCents.toFixed(2)}c below minimum ${config.w1.minEdgeCents}c`
      };
    }

    if (confidence < config.w1.minConfidence) {
      return {
        shouldTrade: false,
        reason: `Confidence ${confidence.toFixed(2)} below minimum ${config.w1.minConfidence.toFixed(2)}`
      };
    }

    // Calculate position sizing using Kelly criterion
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
        strategy: 'W1',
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
