import { WeatherMarket, CalibratedForecast, TradingSignal, TempUnit } from '../types';

export interface StrategyEvaluation {
  shouldTrade: boolean;
  signal?: Omit<TradingSignal, 'signalId' | 'createdAt'>;
  reason?: string;
}

export interface IStrategy {
  name: string;
  evaluate(
    market: WeatherMarket,
    forecast: CalibratedForecast,
    forecastProbability: number,
    unit: TempUnit
  ): StrategyEvaluation;
}
