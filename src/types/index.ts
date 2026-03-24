// ============================================================
// Core Types for Polymarket Weather Trading System
// ============================================================

// --- City & Config ---

export type TempUnit = 'F' | 'C';
export type Region = 'us' | 'eu' | 'asia' | 'latam' | 'oceania';
export type ForecastSource = 'nws' | 'openweather' | 'qweather' | 'weatherapi';
export type TradingMode = 'simulation' | 'shadow' | 'live';
export type Strategy = 'W1' | 'W2' | 'W3';
export type TradeSide = 'BUY_YES' | 'BUY_NO' | 'SELL_YES' | 'SELL_NO';
export type TradeStatus = 'open' | 'settled_win' | 'settled_loss' | 'closed';
export type PositionStatus = 'open' | 'settled_win' | 'settled_loss';
export type CityConfigStatus = 'configured' | 'auto-configured' | 'unconfigured';

export interface CityConfig {
  name: string;
  icao: string;
  lat: number;
  lon: number;
  tz: string;
  unit: TempUnit;
  region: Region;
  primarySource: ForecastSource;
  backupSource: ForecastSource;
  status?: CityConfigStatus;
}

// --- Weather Forecast ---

export interface ForecastResult {
  city: string;
  source: ForecastSource;
  forecastMax: number;
  forecastMin?: number;
  sigma: number;
  unit: TempUnit;
  targetDate: string; // YYYY-MM-DD
  fetchedAt: string;  // ISO timestamp
  hoursBeforeSettlement: number;
}

export interface CalibratedForecast extends ForecastResult {
  rawMax: number;
  bias: number;
  calibratedMax: number;
  calibratedSigma: number;
}

// --- Market ---

export type BucketType = 'single' | 'range' | 'lower_bound' | 'upper_bound';

export interface TemperatureBucket {
  type: BucketType;
  low: number;        // lower temp value
  high: number;       // upper temp value (same as low for single °C)
  unit: TempUnit;
  label: string;      // e.g. "56-57°F" or "13°C" or "4°C or below"
}

export interface WeatherMarket {
  marketId: string;
  conditionId: string;
  yesTokenId: string;
  noTokenId: string;
  slug: string;
  question: string;
  city: string;
  targetDate: string;
  bucket: TemperatureBucket;
  yesPrice: number;
  noPrice: number;
  volume: number;
  liquidity: number;
  endDate: string;
  active: boolean;
  description?: string;
}

export interface WeatherEvent {
  eventId: string;
  slug: string;
  title: string;
  city: string;
  targetDate: string;
  unit: TempUnit;
  markets: WeatherMarket[];
  totalVolume: number;
  totalLiquidity: number;
}

// --- Signal & Trade ---

export interface TradingSignal {
  signalId: string;
  marketId: string;
  city: string;
  targetDate: string;
  bucket: TemperatureBucket;
  strategy: Strategy;
  side: TradeSide;
  forecastMax: number;
  forecastSigma: number;
  forecastProbability: number;
  marketNoPrice: number;
  marketYesPrice: number;
  impliedNoProbability: number;
  edgeCents: number;
  kellyFraction: number;
  recommendedSize: number;
  confidence: number;
  dataSource: ForecastSource;
  createdAt: string;
}

export interface TradeRecord {
  tradeId: string;
  signalId: string;
  marketId: string;
  conditionId?: string;
  tokenId?: string;
  city: string;
  targetDate: string;
  targetTemp: number;
  bucketLabel?: string;
  unit: TempUnit;
  side: TradeSide;
  strategy: Strategy;
  price: number;
  size: number;
  shares: number;
  fee: number;
  status: TradeStatus;
  pnl?: number;
  forecastMax?: number;
  forecastSigma?: number;
  forecastProbability?: number;
  edgeCents?: number;
  confidence?: number;
  dataSource?: ForecastSource;
  createdAt: string;
  settledAt?: string;
  settlementTemp?: number;
  settlementSource?: string;
}

export interface Position {
  positionId: string;
  marketId: string;
  city: string;
  targetDate: string;
  targetTemp: number;
  bucketLabel?: string;
  side: TradeSide;
  strategy: Strategy;
  shares: number;
  avgEntryPrice: number;
  totalCost: number;
  status: PositionStatus;
  realizedPnl?: number;
  currentPrice?: number;
  unrealizedPnl?: number;
  priceUpdatedAt?: string;
  openedAt: string;
  settledAt?: string;
  expiresAt: string;
  settlementTemp?: number;
  settlementSource?: string;
}

// --- Calibration ---

export interface CityCalibration {
  city: string;
  source: ForecastSource;
  rollingBias: number;
  rollingMae: number;
  rollingRmse: number;
  sampleCount: number;
  alpha: number;
  lastUpdated: string;
}

// --- Risk ---

export interface RiskCheck {
  passed: boolean;
  reason?: string;
}

export interface PortfolioSnapshot {
  totalCapital: number;
  deployedCapital: number;
  availableCapital: number;
  openPositions: number;
  totalTrades: number;
  winCount: number;
  lossCount: number;
  totalPnl: number;
  winRate: number;
}

// --- Order Book ---

export interface OrderBookLevel {
  price: number;
  size: number;
}

export interface OrderBook {
  market: string;
  assetId: string;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  minOrderSize: number;
  tickSize: number;
  negRisk: boolean;
  lastTradePrice: number;
}

// --- WebSocket ---

export interface WSMessage {
  type: 'signal' | 'trade' | 'position_update' | 'portfolio' | 'forecast' | 'error' | 'status';
  data: unknown;
  timestamp: string;
}
