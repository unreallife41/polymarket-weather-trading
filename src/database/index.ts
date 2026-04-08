// ============================================================
// SQLite Database Wrapper
// Provides all database operations for the weather trading system
// ============================================================

// eslint-disable-next-line @typescript-eslint/no-var-requires
const Database = require('better-sqlite3');
import logger from '../utils/logger';
import {
  TradingSignal,
  TradeRecord,
  Position,
  CityCalibration,
  PortfolioSnapshot,
  TradeStatus,
  PositionStatus,
  ForecastSource,
  WeatherEvent,
} from '../types';

// Declare node modules (workaround for type resolution issues)
declare const require: any;
declare const __dirname: string;
const fs = require('fs');
const path = require('path');

// ============================================================
// Global State
// ============================================================

let db: any = null;

// ============================================================
// Initialization
// ============================================================

/**
 * Initialize database connection and schema
 * @param dbPath - Path to SQLite database file
 * @returns Database instance
 */
export function initDatabase(dbPath: string): any {
  // Ensure data directory exists
  const dbDir = path.dirname(dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  // Open database connection
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  // Read and execute schema
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf-8');
  db.exec(schema);

  // Schema migrations for existing databases
  runMigrations(db);

  logger.info('[Database] Initialized', { path: dbPath });
  return db;
}

/**
 * Get current database instance
 * @throws Error if database not initialized
 */
export function getDb(): any {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

/**
 * Close database connection
 */
export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
    logger.info('[Database] Connection closed');
  }
}

// ============================================================
// Migrations
// ============================================================

function runMigrations(database: any): void {
  // Helper: check if column exists
  const hasColumn = (table: string, column: string): boolean => {
    const cols = database.pragma(`table_info(${table})`) as any[];
    return cols.some((c: any) => c.name === column);
  };

  // Migration: add position monitoring columns
  if (!hasColumn('positions', 'current_price')) {
    database.exec('ALTER TABLE positions ADD COLUMN current_price REAL');
  }
  if (!hasColumn('positions', 'unrealized_pnl')) {
    database.exec('ALTER TABLE positions ADD COLUMN unrealized_pnl REAL');
  }
  if (!hasColumn('positions', 'price_updated_at')) {
    database.exec('ALTER TABLE positions ADD COLUMN price_updated_at TEXT');
  }

  // Migration: add bucket_label to trades (added in settlement/bucket support)
  if (!hasColumn('trades', 'bucket_label')) {
    database.exec('ALTER TABLE trades ADD COLUMN bucket_label TEXT');
    logger.info('[Database] Migration: added bucket_label to trades');
  }
  // Migration: add unit to trades (added in multi-unit support)
  if (!hasColumn('trades', 'unit')) {
    database.exec("ALTER TABLE trades ADD COLUMN unit TEXT DEFAULT 'F'");
    logger.info('[Database] Migration: added unit to trades');
  }
  // Migration: add bucket_label to positions (in case created before schema update)
  if (!hasColumn('positions', 'bucket_label')) {
    database.exec('ALTER TABLE positions ADD COLUMN bucket_label TEXT');
    logger.info('[Database] Migration: added bucket_label to positions');
  }

  // Migration: add settlement audit columns to positions
  if (!hasColumn('positions', 'settlement_temp')) {
    database.exec('ALTER TABLE positions ADD COLUMN settlement_temp INTEGER');
    logger.info('[Database] Migration: added settlement_temp to positions');
  }
  if (!hasColumn('positions', 'settlement_source')) {
    database.exec('ALTER TABLE positions ADD COLUMN settlement_source TEXT');
    logger.info('[Database] Migration: added settlement_source to positions');
  }

  // Migration: add settlement_source to trades
  if (!hasColumn('trades', 'settlement_source')) {
    database.exec('ALTER TABLE trades ADD COLUMN settlement_source TEXT');
    logger.info('[Database] Migration: added settlement_source to trades');
  }

  // Migration: market snapshots raw data collection tables
  database.exec(`
    CREATE TABLE IF NOT EXISTS scan_cycles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cycle_id TEXT NOT NULL UNIQUE,
      started_at TEXT NOT NULL,
      events_found INTEGER NOT NULL DEFAULT 0,
      markets_snapshotted INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT
    )
  `);
  database.exec('CREATE INDEX IF NOT EXISTS idx_scan_cycles_started_at ON scan_cycles(started_at)');

  database.exec(`
    CREATE TABLE IF NOT EXISTS market_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cycle_id TEXT NOT NULL,
      scanned_at TEXT NOT NULL,
      event_id TEXT NOT NULL,
      market_id TEXT NOT NULL,
      condition_id TEXT NOT NULL,
      yes_token_id TEXT NOT NULL,
      no_token_id TEXT NOT NULL,
      city TEXT NOT NULL,
      target_date TEXT NOT NULL,
      bucket_label TEXT NOT NULL,
      bucket_type TEXT NOT NULL,
      bucket_low REAL NOT NULL,
      bucket_high REAL NOT NULL,
      unit TEXT NOT NULL DEFAULT 'F',
      yes_price REAL NOT NULL,
      no_price REAL NOT NULL,
      volume REAL NOT NULL DEFAULT 0,
      liquidity REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      end_date TEXT
    )
  `);
  database.exec('CREATE INDEX IF NOT EXISTS idx_market_snapshots_cycle_id ON market_snapshots(cycle_id)');
  database.exec('CREATE INDEX IF NOT EXISTS idx_market_snapshots_scanned_at ON market_snapshots(scanned_at)');
  database.exec('CREATE INDEX IF NOT EXISTS idx_market_snapshots_market_id ON market_snapshots(market_id)');
  database.exec('CREATE INDEX IF NOT EXISTS idx_market_snapshots_city_date ON market_snapshots(city, target_date)');
  logger.info('[Database] Migration: scan_cycles and market_snapshots tables ensured');
}

// ============================================================
// Signals
// ============================================================

/**
 * Insert a trading signal
 */
export function insertSignal(signal: Omit<TradingSignal, 'createdAt'> & { executed?: boolean; rejectedReason?: string }): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    INSERT INTO signals (
      signal_id, market_id, city, target_date, target_temp,
      strategy, forecast_max, forecast_sigma, forecast_probability,
      market_no_price, implied_no_probability, edge_cents,
      kelly_fraction, recommended_size, confidence, executed,
      rejected_reason, data_source
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    signal.signalId,
    signal.marketId,
    signal.city,
    signal.targetDate,
    signal.bucket.low, // Use low temp as target_temp
    signal.strategy,
    signal.forecastMax,
    signal.forecastSigma,
    signal.forecastProbability,
    signal.marketNoPrice,
    signal.impliedNoProbability,
    signal.edgeCents,
    signal.kellyFraction,
    signal.recommendedSize,
    signal.confidence,
    signal.executed ? 1 : 0,
    signal.rejectedReason || null,
    signal.dataSource
  );
}

/**
 * Get recent signals
 */
export function getRecentSignals(limit: number = 50): TradingSignal[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM signals
    ORDER BY created_at DESC
    LIMIT ?
  `);

  const rows = stmt.all(limit) as any[];
  return rows.map(mapRowToSignal);
}

/**
 * Mark signal as executed
 */
export function markSignalExecuted(signalId: string): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    UPDATE signals
    SET executed = 1
    WHERE signal_id = ?
  `);

  stmt.run(signalId);
}

/**
 * Mark signal as rejected
 */
export function markSignalRejected(signalId: string, reason: string): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    UPDATE signals
    SET executed = 0, rejected_reason = ?
    WHERE signal_id = ?
  `);

  stmt.run(reason, signalId);
}

// ============================================================
// Trades
// ============================================================

/**
 * Insert a trade record
 */
export function insertTrade(trade: TradeRecord): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    INSERT INTO trades (
      trade_id, signal_id, market_id, condition_id, token_id,
      city, target_date, target_temp, bucket_label, unit, side, strategy,
      price, size, shares, fee, status, pnl,
      forecast_max, forecast_sigma, forecast_probability,
      edge_cents, confidence, data_source, created_at,
      settled_at, settlement_temp
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    trade.tradeId,
    trade.signalId,
    trade.marketId,
    trade.conditionId || null,
    trade.tokenId || null,
    trade.city,
    trade.targetDate,
    trade.targetTemp,
    trade.bucketLabel || null,
    trade.unit,
    trade.side,
    trade.strategy,
    trade.price,
    trade.size,
    trade.shares,
    trade.fee,
    trade.status,
    trade.pnl || null,
    trade.forecastMax || null,
    trade.forecastSigma || null,
    trade.forecastProbability || null,
    trade.edgeCents || null,
    trade.confidence || null,
    trade.dataSource || null,
    trade.createdAt,
    trade.settledAt || null,
    trade.settlementTemp || null
  );
}

/**
 * Update trade status and settlement data
 */
export function updateTradeStatus(
  tradeId: string,
  status: TradeStatus,
  pnl?: number,
  settlementTemp?: number,
  settledAt?: string,
  settlementSource?: string
): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    UPDATE trades
    SET status = ?, pnl = ?, settlement_temp = ?, settled_at = ?, settlement_source = ?
    WHERE trade_id = ?
  `);

  stmt.run(
    status,
    pnl !== undefined ? pnl : null,
    settlementTemp !== undefined ? settlementTemp : null,
    settledAt || null,
    settlementSource || null,
    tradeId
  );
}

/**
 * Get trades from today
 */
export function getTodayTrades(): TradeRecord[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM trades
    WHERE date(created_at) = date('now')
    ORDER BY created_at DESC
  `);

  const rows = stmt.all() as any[];
  return rows.map(mapRowToTrade);
}

/**
 * Get trades by strategy
 */
export function getTradesByStrategy(strategy: string): TradeRecord[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM trades
    WHERE strategy = ?
    ORDER BY created_at DESC
  `);

  const rows = stmt.all(strategy) as any[];
  return rows.map(mapRowToTrade);
}

/**
 * Get daily PnL
 */
export function getDailyPnl(date?: string): number {
  if (!db) throw new Error('Database not initialized');

  const targetDate = date || new Date().toISOString().split('T')[0];

  const stmt = db.prepare(`
    SELECT COALESCE(SUM(pnl), 0) as total_pnl
    FROM trades
    WHERE date(created_at) = ?
  `);

  const result = stmt.get(targetDate) as any;
  return result.total_pnl || 0;
}

/**
 * Get settlement summary grouped by target date
 */
export function getSettlementSummary(): { date: string; wins: number; losses: number; pnl: number }[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT target_date as date,
           SUM(CASE WHEN status = 'settled_win' THEN 1 ELSE 0 END) as wins,
           SUM(CASE WHEN status = 'settled_loss' THEN 1 ELSE 0 END) as losses,
           COALESCE(SUM(realized_pnl), 0) as pnl
    FROM positions
    WHERE status LIKE 'settled%'
    GROUP BY target_date
    ORDER BY target_date DESC
    LIMIT 30
  `);

  return stmt.all() as any[];
}

/**
 * Get all trades for a specific market
 */
export function getTradesByMarket(marketId: string): TradeRecord[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM trades
    WHERE market_id = ?
    ORDER BY created_at ASC
  `);

  const rows = stmt.all(marketId) as any[];
  return rows.map(mapRowToTrade);
}

// ============================================================
// Positions
// ============================================================

/**
 * Insert a position
 */
export function insertPosition(position: Position): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    INSERT INTO positions (
      position_id, market_id, city, target_date, target_temp, bucket_label,
      side, strategy, shares, avg_entry_price, total_cost,
      status, realized_pnl, opened_at, settled_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    position.positionId,
    position.marketId,
    position.city,
    position.targetDate,
    position.targetTemp,
    position.bucketLabel || null,
    position.side,
    position.strategy,
    position.shares,
    position.avgEntryPrice,
    position.totalCost,
    position.status,
    position.realizedPnl || null,
    position.openedAt,
    position.settledAt || null,
    position.expiresAt
  );
}

/**
 * Update position status
 */
export function updatePositionStatus(
  positionId: string,
  status: PositionStatus,
  pnl?: number,
  settledAt?: string,
  settlementTemp?: number,
  settlementSource?: string
): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    UPDATE positions
    SET status = ?, realized_pnl = ?, settled_at = ?,
        settlement_temp = ?, settlement_source = ?
    WHERE position_id = ?
  `);

  stmt.run(
    status,
    pnl !== undefined ? pnl : null,
    settledAt || null,
    settlementTemp !== undefined ? settlementTemp : null,
    settlementSource || null,
    positionId
  );
}

/**
 * Get all open positions
 */
export function getOpenPositions(): Position[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM positions
    WHERE status = 'open'
    ORDER BY opened_at ASC
  `);

  const rows = stmt.all() as any[];
  return rows.map(mapRowToPosition);
}

/**
 * Update position with current market price and unrealized PnL
 */
export function updatePositionPrice(
  positionId: string,
  currentPrice: number,
  unrealizedPnl: number
): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    UPDATE positions
    SET current_price = ?, unrealized_pnl = ?, price_updated_at = datetime('now')
    WHERE position_id = ?
  `);

  stmt.run(currentPrice, unrealizedPnl, positionId);
}

/**
 * Get positions by city
 */
export function getPositionsByCity(city: string): Position[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM positions
    WHERE city = ?
    ORDER BY opened_at DESC
  `);

  const rows = stmt.all(city) as any[];
  return rows.map(mapRowToPosition);
}

/**
 * Get expired open positions (expires_at has passed)
 */
export function getExpiredPositions(): Position[] {
  if (!db) throw new Error('Database not initialized');

  // Compare using JS-computed ISO string to avoid SQLite datetime() parsing issues.
  // We strip trailing 'Z' and 'T' to ensure consistent SQLite text comparison.
  const nowIso = new Date().toISOString().replace('T', ' ').replace('Z', '');

  const stmt = db.prepare(`
    SELECT * FROM positions
    WHERE status = 'open' AND replace(replace(expires_at, 'T', ' '), 'Z', '') <= ?
    ORDER BY expires_at ASC
  `);

  const rows = stmt.all(nowIso) as any[];

  if (rows.length > 0) {
    logger.info('[settlement] getExpiredPositions found candidates', {
      count: rows.length, nowIso, firstExpiry: rows[0].expires_at,
    });
  }

  return rows.map(mapRowToPosition);
}

/**
 * Get the open trade matching a position's market and city
 */
export function getOpenTradeByMarket(marketId: string, city: string): TradeRecord | null {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM trades
    WHERE market_id = ? AND city = ? AND status = 'open'
    LIMIT 1
  `);

  const row = stmt.get(marketId, city) as any;
  return row ? mapRowToTrade(row) : null;
}

/**
 * Get all positions (including settled), ordered by most recent first
 */
export function getAllPositions(limit: number = 100): Position[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM positions
    ORDER BY opened_at DESC
    LIMIT ?
  `);

  const rows = stmt.all(limit) as any[];
  return rows.map(mapRowToPosition);
}

/**
 * Get positions by status filter, supporting "settled" (both win+loss) and specific statuses
 */
export function getPositionsByStatus(status: string, limit: number = 200): Position[] {
  if (!db) throw new Error('Database not initialized');

  let stmt;
  if (status === 'settled') {
    stmt = db.prepare(`
      SELECT * FROM positions
      WHERE status LIKE 'settled%'
      ORDER BY settled_at DESC
      LIMIT ?
    `);
    return (stmt.all(limit) as any[]).map(mapRowToPosition);
  }

  stmt = db.prepare(`
    SELECT * FROM positions
    WHERE status = ?
    ORDER BY opened_at DESC
    LIMIT ?
  `);
  return (stmt.all(status, limit) as any[]).map(mapRowToPosition);
}

/**
 * Get all trades (including settled), ordered by most recent first
 */
export function getAllTrades(limit: number = 100): TradeRecord[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM trades
    ORDER BY created_at DESC
    LIMIT ?
  `);

  const rows = stmt.all(limit) as any[];
  return rows.map(mapRowToTrade);
}

/**
 * Get trades with pagination and optional filters
 */
export function getTradesPage(options: {
  page?: number;
  pageSize?: number;
  status?: string;
  strategy?: string;
  city?: string;
}): { trades: TradeRecord[]; total: number; page: number; pageSize: number; totalPages: number } {
  if (!db) throw new Error('Database not initialized');

  const page = Math.max(1, options.page || 1);
  const pageSize = Math.min(200, Math.max(1, options.pageSize || 50));
  const offset = (page - 1) * pageSize;

  // Build WHERE clause
  const conditions: string[] = [];
  const params: any[] = [];

  if (options.status) {
    if (options.status === 'settled') {
      conditions.push("status LIKE 'settled%'");
    } else {
      conditions.push('status = ?');
      params.push(options.status);
    }
  }
  if (options.strategy) {
    conditions.push('strategy = ?');
    params.push(options.strategy.toUpperCase());
  }
  if (options.city) {
    conditions.push('city = ?');
    params.push(options.city);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  // Get total count
  const countStmt = db.prepare(`SELECT COUNT(*) as total FROM trades ${whereClause}`);
  const countResult = countStmt.get(...params) as any;
  const total = countResult.total;

  // Get page of trades
  const dataStmt = db.prepare(`
    SELECT * FROM trades ${whereClause}
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `);
  const rows = dataStmt.all(...params, pageSize, offset) as any[];

  return {
    trades: rows.map(mapRowToTrade),
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}

/**
 * Get positions by target date
 */
export function getPositionsByDate(date: string): Position[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM positions
    WHERE target_date = ?
    ORDER BY opened_at DESC
  `);

  const rows = stmt.all(date) as any[];
  return rows.map(mapRowToPosition);
}

// ============================================================
// Forecast History
// ============================================================

export interface ForecastHistoryRecord {
  city: string;
  targetDate: string;
  source: ForecastSource;
  forecastMax: number;
  forecastMin?: number;
  forecastTime: string;
  hoursBeforeSettlement: number;
  actualMax?: number;
  actualSource?: string;
  error?: number;
}

/**
 * Insert forecast history record
 */
export function insertForecastHistory(record: ForecastHistoryRecord): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    INSERT OR IGNORE INTO forecast_history (
      city, target_date, source, forecast_max, forecast_min,
      forecast_time, hours_before_settlement, actual_max,
      actual_source, error
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    record.city,
    record.targetDate,
    record.source,
    record.forecastMax,
    record.forecastMin || null,
    record.forecastTime,
    record.hoursBeforeSettlement,
    record.actualMax || null,
    record.actualSource || null,
    record.error || null
  );
}

/**
 * Get forecast history for a city/date
 */
export function getForecastHistory(city: string, date: string): ForecastHistoryRecord[] {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM forecast_history
    WHERE city = ? AND target_date = ?
    ORDER BY forecast_time ASC
  `);

  const rows = stmt.all(city, date) as any[];
  return rows.map((row) => ({
    city: row.city,
    targetDate: row.target_date,
    source: row.source as ForecastSource,
    forecastMax: row.forecast_max,
    forecastMin: row.forecast_min,
    forecastTime: row.forecast_time,
    hoursBeforeSettlement: row.hours_before_settlement,
    actualMax: row.actual_max,
    actualSource: row.actual_source,
    error: row.error,
  }));
}

/**
 * Update forecast history with actual temperature
 */
export function updateForecastActual(
  city: string,
  targetDate: string,
  actualMax: number,
  actualSource: string
): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    UPDATE forecast_history
    SET actual_max = ?,
        actual_source = ?,
        error = forecast_max - ?
    WHERE city = ? AND target_date = ? AND actual_max IS NULL
  `);

  stmt.run(actualMax, actualSource, actualMax, city, targetDate);
}

// ============================================================
// City Calibration
// ============================================================

/**
 * Get city calibration data
 */
export function getCityCalibration(city: string, source: ForecastSource): CityCalibration | null {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    SELECT * FROM city_calibration
    WHERE city = ? AND source = ?
  `);

  const row = stmt.get(city, source) as any;
  if (!row) return null;

  return {
    city: row.city,
    source: row.source as ForecastSource,
    rollingBias: row.rolling_bias,
    rollingMae: row.rolling_mae,
    rollingRmse: row.rolling_rmse,
    sampleCount: row.sample_count,
    alpha: row.alpha,
    lastUpdated: row.last_updated,
  };
}

/**
 * Insert or update city calibration
 */
export function upsertCityCalibration(
  city: string,
  source: ForecastSource,
  data: Partial<CityCalibration>
): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    INSERT INTO city_calibration (
      city, source, rolling_bias, rolling_mae, rolling_rmse,
      sample_count, alpha, last_updated
    ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(city, source) DO UPDATE SET
      rolling_bias = excluded.rolling_bias,
      rolling_mae = excluded.rolling_mae,
      rolling_rmse = excluded.rolling_rmse,
      sample_count = excluded.sample_count,
      alpha = excluded.alpha,
      last_updated = datetime('now')
  `);

  stmt.run(
    city,
    source,
    data.rollingBias ?? 0,
    data.rollingMae ?? 2.0,
    data.rollingRmse ?? 3.0,
    data.sampleCount ?? 0,
    data.alpha ?? 0.15
  );
}

// ============================================================
// Portfolio Snapshots
// ============================================================

/**
 * Get current portfolio snapshot
 */
export function getPortfolioSnapshot(): PortfolioSnapshot {
  if (!db) throw new Error('Database not initialized');

  // Calculate from trades table
  const stmt = db.prepare(`
    SELECT
      COUNT(*) as total_trades,
      SUM(CASE WHEN status = 'settled_win' THEN 1 ELSE 0 END) as win_count,
      SUM(CASE WHEN status = 'settled_loss' THEN 1 ELSE 0 END) as loss_count,
      COALESCE(SUM(pnl), 0) as total_pnl
    FROM trades
  `);

  const tradeStats = stmt.get() as any;

  // Count open positions
  const posStmt = db.prepare(`
    SELECT
      COUNT(*) as open_positions,
      COALESCE(SUM(total_cost), 0) as deployed_capital
    FROM positions
    WHERE status = 'open'
  `);

  const posStats = posStmt.get() as any;

  const { config } = require('../config');
  const totalCapital = config.bankroll;
  const deployedCapital = posStats.deployed_capital || 0;
  const availableCapital = totalCapital - deployedCapital + tradeStats.total_pnl;

  const totalTrades = tradeStats.total_trades || 0;
  const winCount = tradeStats.win_count || 0;
  const lossCount = tradeStats.loss_count || 0;
  const settledTrades = winCount + lossCount;
  const winRate = settledTrades > 0 ? (winCount / settledTrades) * 100 : 0;

  return {
    totalCapital,
    deployedCapital,
    availableCapital,
    openPositions: posStats.open_positions || 0,
    totalTrades,
    winCount,
    lossCount,
    totalPnl: tradeStats.total_pnl || 0,
    winRate,
  };
}

/**
 * Insert portfolio snapshot
 */
export function insertPortfolioSnapshot(snapshot: PortfolioSnapshot): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    INSERT INTO portfolio_snapshots (
      total_capital, deployed_capital, available_capital,
      open_positions, total_trades, win_count, loss_count,
      total_pnl, win_rate
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    snapshot.totalCapital,
    snapshot.deployedCapital,
    snapshot.availableCapital,
    snapshot.openPositions,
    snapshot.totalTrades,
    snapshot.winCount,
    snapshot.lossCount,
    snapshot.totalPnl,
    snapshot.winRate
  );
}

// ============================================================
// Source Divergence (P2-7: WU-OM tracking)
// ============================================================

export interface SourceDivergenceRecord {
  city: string;
  targetDate: string;
  bucketLabel: string;
  pmOutcome: 'yes' | 'no';
  wuInferredTemp: number | null;
  omActualTemp: number | null;
  divergence: number | null;
  settlementSource: string;
}

/**
 * Record source divergence when a Polymarket settlement occurs.
 * WU inferred temp = bucket midpoint if YES wins, null if NO wins.
 */
export function insertSourceDivergence(record: SourceDivergenceRecord): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    INSERT OR REPLACE INTO source_divergence (
      city, target_date, bucket_label, pm_outcome,
      wu_inferred_temp, om_actual_temp, divergence, settlement_source
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    record.city,
    record.targetDate,
    record.bucketLabel,
    record.pmOutcome,
    record.wuInferredTemp,
    record.omActualTemp,
    record.divergence,
    record.settlementSource,
  );
}

/**
 * Get source divergence stats for a city (for adaptive source variance).
 * Returns { count, meanDivergence, stdDivergence } or null if insufficient data.
 */
export function getCitySourceDivergence(city: string): {
  count: number;
  meanDivergence: number;
  stdDivergence: number;
  absMeanDivergence: number;
} | null {
  if (!db) throw new Error('Database not initialized');

  const row = db.prepare(`
    SELECT
      COUNT(*) as count,
      AVG(divergence) as mean_div,
      AVG(ABS(divergence)) as abs_mean_div
    FROM source_divergence
    WHERE city = ? AND divergence IS NOT NULL
  `).get(city) as any;

  if (!row || row.count < 3) return null;

  // Calculate std deviation
  const rows = db.prepare(`
    SELECT divergence FROM source_divergence
    WHERE city = ? AND divergence IS NOT NULL
  `).all(city) as { divergence: number }[];

  const mean = row.mean_div;
  const variance = rows.reduce((sum, r) => sum + Math.pow(r.divergence - mean, 2), 0) / rows.length;
  const std = Math.sqrt(variance);

  return {
    count: row.count,
    meanDivergence: mean,
    stdDivergence: std,
    absMeanDivergence: row.abs_mean_div,
  };
}

/**
 * Get all source divergence records (for API/reporting).
 */
export function getSourceDivergenceAll(limit: number = 200): SourceDivergenceRecord[] {
  if (!db) throw new Error('Database not initialized');

  return db.prepare(`
    SELECT city, target_date, bucket_label, pm_outcome,
           wu_inferred_temp, om_actual_temp, divergence, settlement_source
    FROM source_divergence
    ORDER BY created_at DESC
    LIMIT ?
  `).all(limit).map((row: any) => ({
    city: row.city,
    targetDate: row.target_date,
    bucketLabel: row.bucket_label,
    pmOutcome: row.pm_outcome,
    wuInferredTemp: row.wu_inferred_temp,
    omActualTemp: row.om_actual_temp,
    divergence: row.divergence,
    settlementSource: row.settlement_source,
  }));
}

// ============================================================
// Shadow Signals (BUY_YES Phase 1)
// ============================================================

export interface ShadowSignalRecord {
  signalId: string;
  marketId: string;
  city: string;
  targetDate: string;
  bucketLabel: string;
  targetTemp: number;
  unit: string;
  strategy: string;
  side: string;
  yesPrice: number;
  forecastProb: number;
  edgeCents: number;
  kellyFraction: number;
  hypotheticalSize: number;
  hypotheticalCost: number;
  forecastMax: number;
  forecastSigma: number;
  dataSource?: string;
  // Settlement
  pmOutcome?: string;
  isWin?: number;
  hypotheticalPnl?: number;
  settledAt?: string;
  settlementSource?: string;
  // Liquidity
  yesBestAsk?: number;
  yesBestBid?: number;
  yesSpreadCents?: number;
  yesDepthDollars?: number;
  createdAt?: string;
}

/**
 * Insert a BUY_YES shadow signal
 */
export function insertShadowSignal(signal: ShadowSignalRecord): void {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    INSERT INTO shadow_signals (
      signal_id, market_id, city, target_date, bucket_label,
      target_temp, unit, strategy, side,
      yes_price, forecast_prob, edge_cents, kelly_fraction,
      hypothetical_size, hypothetical_cost,
      forecast_max, forecast_sigma, data_source,
      yes_best_ask, yes_best_bid, yes_spread_cents, yes_depth_dollars
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    signal.signalId,
    signal.marketId,
    signal.city,
    signal.targetDate,
    signal.bucketLabel,
    signal.targetTemp,
    signal.unit,
    signal.strategy || 'W3',
    signal.side || 'BUY_YES',
    signal.yesPrice,
    signal.forecastProb,
    signal.edgeCents,
    signal.kellyFraction,
    signal.hypotheticalSize,
    signal.hypotheticalCost,
    signal.forecastMax,
    signal.forecastSigma,
    signal.dataSource || null,
    signal.yesBestAsk ?? null,
    signal.yesBestBid ?? null,
    signal.yesSpreadCents ?? null,
    signal.yesDepthDollars ?? null,
  );
}

/**
 * Get unsettled shadow signals for a given city+targetDate
 */
export function getUnsettledShadowSignals(city: string, targetDate: string): ShadowSignalRecord[] {
  if (!db) throw new Error('Database not initialized');

  const rows = db.prepare(`
    SELECT * FROM shadow_signals
    WHERE city = ? AND target_date = ? AND is_win IS NULL
  `).all(city, targetDate) as any[];

  return rows.map(mapRowToShadowSignal);
}

/**
 * Settle a shadow signal with PM outcome
 */
export function settleShadowSignal(
  signalId: string,
  pmOutcome: string,
  isWin: boolean,
  hypotheticalPnl: number,
  settlementSource: string
): void {
  if (!db) throw new Error('Database not initialized');

  db.prepare(`
    UPDATE shadow_signals
    SET pm_outcome = ?, is_win = ?, hypothetical_pnl = ?,
        settled_at = datetime('now'), settlement_source = ?
    WHERE signal_id = ?
  `).run(pmOutcome, isWin ? 1 : 0, hypotheticalPnl, settlementSource, signalId);
}

/**
 * Get shadow signal performance summary
 */
export function getShadowSignalSummary(): {
  total: number;
  settled: number;
  wins: number;
  losses: number;
  winRate: number;
  totalPnl: number;
  avgEdge: number;
} {
  if (!db) throw new Error('Database not initialized');

  const row = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN is_win IS NOT NULL THEN 1 ELSE 0 END) as settled,
      SUM(CASE WHEN is_win = 1 THEN 1 ELSE 0 END) as wins,
      SUM(CASE WHEN is_win = 0 THEN 1 ELSE 0 END) as losses,
      COALESCE(SUM(hypothetical_pnl), 0) as total_pnl,
      AVG(edge_cents) as avg_edge
    FROM shadow_signals
  `).get() as any;

  const settled = row.settled || 0;
  const wins = row.wins || 0;

  return {
    total: row.total || 0,
    settled,
    wins,
    losses: row.losses || 0,
    winRate: settled > 0 ? (wins / settled) * 100 : 0,
    totalPnl: row.total_pnl || 0,
    avgEdge: row.avg_edge || 0,
  };
}

/**
 * Get all shadow signals (for API)
 */
export function getShadowSignals(limit: number = 100): ShadowSignalRecord[] {
  if (!db) throw new Error('Database not initialized');

  const rows = db.prepare(`
    SELECT * FROM shadow_signals
    ORDER BY created_at DESC
    LIMIT ?
  `).all(limit) as any[];

  return rows.map(mapRowToShadowSignal);
}

function mapRowToShadowSignal(row: any): ShadowSignalRecord {
  return {
    signalId: row.signal_id,
    marketId: row.market_id,
    city: row.city,
    targetDate: row.target_date,
    bucketLabel: row.bucket_label,
    targetTemp: row.target_temp,
    unit: row.unit,
    strategy: row.strategy,
    side: row.side,
    yesPrice: row.yes_price,
    forecastProb: row.forecast_prob,
    edgeCents: row.edge_cents,
    kellyFraction: row.kelly_fraction,
    hypotheticalSize: row.hypothetical_size,
    hypotheticalCost: row.hypothetical_cost,
    forecastMax: row.forecast_max,
    forecastSigma: row.forecast_sigma,
    dataSource: row.data_source,
    pmOutcome: row.pm_outcome,
    isWin: row.is_win,
    hypotheticalPnl: row.hypothetical_pnl,
    settledAt: row.settled_at,
    settlementSource: row.settlement_source,
    yesBestAsk: row.yes_best_ask,
    yesBestBid: row.yes_best_bid,
    yesSpreadCents: row.yes_spread_cents,
    yesDepthDollars: row.yes_depth_dollars,
    createdAt: row.created_at,
  };
}

// ============================================================
// Mapping Functions
// ============================================================

function mapRowToSignal(row: any): TradingSignal {
  return {
    signalId: row.signal_id,
    marketId: row.market_id,
    city: row.city,
    targetDate: row.target_date,
    bucket: {
      type: 'single',
      low: row.target_temp,
      high: row.target_temp,
      unit: 'F',
      label: `${row.target_temp}°F`,
    },
    strategy: row.strategy,
    side: 'BUY_NO',
    forecastMax: row.forecast_max,
    forecastSigma: row.forecast_sigma,
    forecastProbability: row.forecast_probability,
    marketNoPrice: row.market_no_price,
    marketYesPrice: 1 - row.market_no_price,
    impliedNoProbability: row.implied_no_probability,
    edgeCents: row.edge_cents,
    kellyFraction: row.kelly_fraction,
    recommendedSize: row.recommended_size,
    confidence: row.confidence,
    dataSource: row.data_source as ForecastSource,
    createdAt: row.created_at,
  };
}

function mapRowToTrade(row: any): TradeRecord {
  return {
    tradeId: row.trade_id,
    signalId: row.signal_id,
    marketId: row.market_id,
    conditionId: row.condition_id,
    tokenId: row.token_id,
    city: row.city,
    targetDate: row.target_date,
    targetTemp: row.target_temp,
    bucketLabel: row.bucket_label,
    unit: row.unit,
    side: row.side,
    strategy: row.strategy,
    price: row.price,
    size: row.size,
    shares: row.shares,
    fee: row.fee,
    status: row.status,
    pnl: row.pnl,
    forecastMax: row.forecast_max,
    forecastSigma: row.forecast_sigma,
    forecastProbability: row.forecast_probability,
    edgeCents: row.edge_cents,
    confidence: row.confidence,
    dataSource: row.data_source,
    createdAt: row.created_at,
    settledAt: row.settled_at,
    settlementTemp: row.settlement_temp,
    settlementSource: row.settlement_source,
  };
}

function mapRowToPosition(row: any): Position {
  return {
    positionId: row.position_id,
    marketId: row.market_id,
    city: row.city,
    targetDate: row.target_date,
    targetTemp: row.target_temp,
    bucketLabel: row.bucket_label,
    side: row.side,
    strategy: row.strategy,
    shares: row.shares,
    avgEntryPrice: row.avg_entry_price,
    totalCost: row.total_cost,
    status: row.status,
    realizedPnl: row.realized_pnl,
    currentPrice: row.current_price,
    unrealizedPnl: row.unrealized_pnl,
    priceUpdatedAt: row.price_updated_at,
    openedAt: row.opened_at,
    settledAt: row.settled_at,
    expiresAt: row.expires_at,
    settlementTemp: row.settlement_temp,
    settlementSource: row.settlement_source,
  };
}

// ============================================================
// Market Snapshots (Raw Data Collection)
// ============================================================

export interface MarketSnapshotQueryOptions {
  marketId?: string;
  city?: string;
  targetDate?: string;
  fromTime?: string;
  toTime?: string;
  cycleId?: string;
  limit?: number;
  offset?: number;
}

/**
 * Record the start of a scan cycle
 */
export function insertScanCycle(cycleId: string, startedAt: string): void {
  if (!db) throw new Error('Database not initialized');
  db.prepare('INSERT INTO scan_cycles (cycle_id, started_at) VALUES (?, ?)').run(cycleId, startedAt);
}

/**
 * Batch-insert all market price snapshots for a scan cycle (transactional)
 */
export function insertMarketSnapshotBatch(cycleId: string, scannedAt: string, events: WeatherEvent[]): number {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(`
    INSERT INTO market_snapshots (
      cycle_id, scanned_at, event_id, market_id, condition_id,
      yes_token_id, no_token_id, city, target_date,
      bucket_label, bucket_type, bucket_low, bucket_high, unit,
      yes_price, no_price, volume, liquidity, active, end_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertMany = db.transaction((rows: any[][]) => {
    for (const row of rows) stmt.run(...row);
    return rows.length;
  });

  const rows: any[][] = [];
  for (const event of events) {
    for (const market of event.markets) {
      if (!market.conditionId) continue;
      rows.push([
        cycleId, scannedAt, event.eventId, market.marketId,
        market.conditionId, market.yesTokenId || '', market.noTokenId || '',
        market.city, market.targetDate,
        market.bucket.label, market.bucket.type, market.bucket.low, market.bucket.high, market.bucket.unit,
        market.yesPrice, market.noPrice, market.volume || 0, market.liquidity || 0,
        market.active ? 1 : 0, market.endDate || null,
      ]);
    }
  }

  const count = insertMany(rows) as number;

  db.prepare(`
    UPDATE scan_cycles SET events_found = ?, markets_snapshotted = ?, completed_at = datetime('now')
    WHERE cycle_id = ?
  `).run(events.length, count, cycleId);

  return count;
}

/**
 * Purge market snapshots older than retentionDays
 */
export function purgeOldMarketSnapshots(retentionDays: number = 30): number {
  if (!db) throw new Error('Database not initialized');

  db.prepare("DELETE FROM scan_cycles WHERE started_at < datetime('now', ?)").run(`-${retentionDays} days`);
  const result = db.prepare("DELETE FROM market_snapshots WHERE scanned_at < datetime('now', ?)").run(`-${retentionDays} days`);
  return result.changes as number;
}

/**
 * Query market snapshots with filtering and pagination
 */
export function getMarketSnapshots(opts: MarketSnapshotQueryOptions): { rows: any[]; total: number } {
  if (!db) throw new Error('Database not initialized');

  const conditions: string[] = [];
  const params: any[] = [];

  if (opts.cycleId)    { conditions.push('cycle_id = ?');    params.push(opts.cycleId); }
  if (opts.marketId)   { conditions.push('market_id = ?');   params.push(opts.marketId); }
  if (opts.city)       { conditions.push('city = ?');        params.push(opts.city); }
  if (opts.targetDate) { conditions.push('target_date = ?'); params.push(opts.targetDate); }
  if (opts.fromTime)   { conditions.push('scanned_at >= ?'); params.push(opts.fromTime); }
  if (opts.toTime)     { conditions.push('scanned_at <= ?'); params.push(opts.toTime); }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(opts.limit ?? 1000, 10000);
  const offset = opts.offset ?? 0;

  const total = (db.prepare(`SELECT COUNT(*) as c FROM market_snapshots ${where}`).get(...params) as any).c;
  const rows = db.prepare(`
    SELECT * FROM market_snapshots ${where}
    ORDER BY scanned_at DESC, city ASC, target_date ASC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  return { rows, total };
}

// ============================================================
// Export All Functions
// ============================================================

export default {
  initDatabase,
  getDb,
  closeDb,
  insertSignal,
  getRecentSignals,
  markSignalExecuted,
  markSignalRejected,
  insertTrade,
  updateTradeStatus,
  getTodayTrades,
  getTradesByStrategy,
  getDailyPnl,
  getTradesByMarket,
  getAllTrades,
  getTradesPage,
  insertPosition,
  updatePositionStatus,
  updatePositionPrice,
  getOpenPositions,
  getExpiredPositions,
  getOpenTradeByMarket,
  getAllPositions,
  getPositionsByCity,
  getPositionsByDate,
  insertForecastHistory,
  getForecastHistory,
  updateForecastActual,
  getCityCalibration,
  upsertCityCalibration,
  getPortfolioSnapshot,
  insertPortfolioSnapshot,
  insertShadowSignal,
  getUnsettledShadowSignals,
  settleShadowSignal,
  getShadowSignalSummary,
  getShadowSignals,
  insertScanCycle,
  insertMarketSnapshotBatch,
  purgeOldMarketSnapshots,
  getMarketSnapshots,
};
