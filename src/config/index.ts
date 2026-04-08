import { TradingMode } from '../types';

export const config = {
  port: parseInt(process.env.PORT || '3002', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  tradingMode: (process.env.TRADING_MODE || 'simulation') as TradingMode,

  poly: {
    privateKey: process.env.POLY_PRIVATE_KEY || '',
    apiKey: process.env.POLY_API_KEY || '',
    apiSecret: process.env.POLY_API_SECRET || '',
    apiPassphrase: process.env.POLY_API_PASSPHRASE || '',
    scaleFactor: parseFloat(process.env.POSITION_SCALE_FACTOR || '1.0'),
  },

  weather: {
    openweatherApiKey: process.env.OPENWEATHER_API_KEY || '',
    qweatherApiKey: process.env.QWEATHER_API_KEY || '',
  },

  bankroll: parseFloat(process.env.INITIAL_BANKROLL || '1000'),
  dbPath: process.env.DB_PATH || './data/weather-trading.db',
  logLevel: process.env.LOG_LEVEL || 'info',

  // Scan & refresh intervals
  scanIntervalMs: 5 * 60_000,        // 5 min
  forecastRefreshMs: 30 * 60_000,     // 30 min

  // W1: Oracle Arbitrage
  w1: {
    minEdgeCents: 3,
    minNoPriceC: 0.80,
    minNoPriceF: 0.72,
    maxNoPrice: parseFloat(process.env.W1_MAX_NO_PRICE || '0.92'),  // P1-4: lowered from 0.98
    minConfidence: 0.50,
  },

  // W3: BUY_YES Shadow / Phase 1
  w3: {
    maxYesPrice: parseFloat(process.env.W3_MAX_YES_PRICE || '0.15'),
    minForecastProb: parseFloat(process.env.W3_MIN_FORECAST_PROB || '0.10'),
    minEdgeCents: parseFloat(process.env.W3_MIN_EDGE_CENTS || '5'),
    maxBuckets: parseInt(process.env.W3_MAX_BUCKETS || '2', 10),       // 2-Bucket strategy
    maxCostPerEvent: parseFloat(process.env.W3_MAX_COST_PER_EVENT || '10'), // 2 x $5
  },

  // W2: Enhanced Settlement Picking
  w2: {
    noThresholdC: 0.85,
    noThresholdF: 0.78,
    maxForecastProbability: 0.05,
    minEdgeCents: parseFloat(process.env.W2_MIN_EDGE_CENTS || '1'),
    minDistanceC: 3.0,
    minDistanceF: 5.0,
    maxHoursBeforeSettlement: 24,
  },

  // Position sizing
  sizing: {
    kellyMultiplier: 0.25,
    maxPositionPct: 0.025,
    maxPositionCost: parseFloat(process.env.MAX_POSITION_COST || '5'),  // P0-1: hard dollar cap per position
    minOrderSize: parseFloat(process.env.MIN_ORDER_SIZE || '1'),
    minPositionSize: parseFloat(process.env.MIN_POSITION_SIZE || '5'),
  },

  // Risk management (key limits configurable via env)
  risk: {
    maxTotalExposure: parseFloat(process.env.MAX_TOTAL_EXPOSURE || '2000'),
    maxDailyLoss: parseFloat(process.env.MAX_DAILY_LOSS || '200'),
    maxConcurrentPositions: parseInt(process.env.MAX_CONCURRENT_POSITIONS || '25', 10),
    maxCityExposure: parseFloat(process.env.MAX_CITY_EXPOSURE || '500'),
    maxPositionsPerCity: parseInt(process.env.MAX_POSITIONS_PER_CITY || '5', 10),
    maxCityConsecutiveLosses: 3,
    maxForecastSigmaC: 4.0,
    maxForecastSigmaF: 7.0,
    minHoursBeforeSettlement: parseInt(process.env.MIN_HOURS_BEFORE_SETTLEMENT || '1', 10),
    maxSpreadCents: parseFloat(process.env.MAX_SPREAD_CENTS || '5'),
    minBookDepth: parseFloat(process.env.MIN_BOOK_DEPTH || '50'),
    minBoundaryDistanceC: 1.0,
    minBoundaryDistanceF: 2.0,
    // Source variance buffer: accounts for systematic difference between
    // our data source (Open-Meteo/OpenWeather/NWS) and Polymarket's settlement
    // source (Weather Underground). Applied via quadrature addition to sigma.
    // Chengdu loss (Day 7): 3C+ gap between OpenWeather and Weather Underground.
    sourceVarianceC: parseFloat(process.env.SOURCE_VARIANCE_C || '1.2'),   // P0-2: lowered from 2.0 (too aggressive)
    sourceVarianceF: parseFloat(process.env.SOURCE_VARIANCE_F || '0.5'),   // P0-2: lowered from 1.0
    // P1-5: Extreme bucket guard forecastProb threshold (was hardcoded 0.08)
    maxForecastProbBuyNo: parseFloat(process.env.MAX_FORECAST_PROB_BUY_NO || '0.12'),
    minCalibrationSamples: 7,
    minCalibrationSamplesSeoul: 14,
    maxCalibrationMaeC: 3.0,
    maxCalibrationMaeF: 5.0,
    // P0-3: Cities paused due to data source divergence or poor WR
    // Seoul/Shanghai/Chengdu: OM vs WU divergence (03-29)
    // Chicago(55% WR), Dallas(64%), Madrid(33%), Atlanta(0%): F-grade cities (04-02)
    // London(60% WR, -$7.44), Singapore(83% WR, -$2.46): independent backtest verified (04-08)
    cityBlacklist: (process.env.CITY_BLACKLIST || 'Seoul,Shanghai,Chengdu,Chicago,Dallas,Madrid,Atlanta,London,Singapore').split(',').map(s => s.trim()).filter(Boolean),
  },

  // Default sigma by forecast horizon
  defaultSigma: {
    C: { 6: 1.4, 12: 2.0, 24: 2.5, 48: 3.3 } as Record<number, number>,
    F: { 6: 2.5, 12: 3.5, 24: 4.5, 48: 6.0 } as Record<number, number>,
  },

  // Gamma API
  gammaApiUrl: 'https://gamma-api.polymarket.com',
  clobApiUrl: 'https://clob.polymarket.com',
  nwsApiUrl: 'https://api.weather.gov',
  openweatherApiUrl: 'https://api.openweathermap.org',
};

export function getSigma(unit: 'F' | 'C', hoursAhead: number): number {
  const table = config.defaultSigma[unit];
  if (hoursAhead <= 6) return table[6];
  if (hoursAhead <= 12) return table[12];
  if (hoursAhead <= 24) return table[24];
  return table[48];
}
