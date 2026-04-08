-- ============================================================
-- Polymarket Weather Trading System - Database Schema
-- SQLite schema for trades, signals, positions, and analytics
-- ============================================================

-- ============================================================
-- Trades Table
-- Stores all executed trades (simulation or live)
-- ============================================================
CREATE TABLE IF NOT EXISTS trades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trade_id TEXT NOT NULL UNIQUE,
  signal_id TEXT NOT NULL,
  market_id TEXT NOT NULL,
  condition_id TEXT,
  token_id TEXT,
  city TEXT NOT NULL,
  target_date TEXT NOT NULL,
  target_temp INTEGER NOT NULL,
  bucket_label TEXT,
  unit TEXT NOT NULL DEFAULT 'F',
  side TEXT NOT NULL,
  strategy TEXT NOT NULL,
  price REAL NOT NULL,
  size REAL NOT NULL,
  shares REAL NOT NULL,
  fee REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open',
  pnl REAL,
  forecast_max REAL,
  forecast_sigma REAL,
  forecast_probability REAL,
  edge_cents REAL,
  confidence REAL,
  data_source TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  settled_at TEXT,
  settlement_temp INTEGER
);

CREATE INDEX IF NOT EXISTS idx_trades_city ON trades(city);
CREATE INDEX IF NOT EXISTS idx_trades_status ON trades(status);
CREATE INDEX IF NOT EXISTS idx_trades_strategy ON trades(strategy);
CREATE INDEX IF NOT EXISTS idx_trades_target_date ON trades(target_date);
CREATE INDEX IF NOT EXISTS idx_trades_created_at ON trades(created_at);

-- ============================================================
-- Signals Table
-- Stores all trading signals (executed or rejected)
-- ============================================================
CREATE TABLE IF NOT EXISTS signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  signal_id TEXT NOT NULL UNIQUE,
  market_id TEXT NOT NULL,
  city TEXT NOT NULL,
  target_date TEXT NOT NULL,
  target_temp INTEGER NOT NULL,
  strategy TEXT NOT NULL,
  forecast_max REAL NOT NULL,
  forecast_sigma REAL NOT NULL,
  forecast_probability REAL NOT NULL,
  market_no_price REAL NOT NULL,
  implied_no_probability REAL NOT NULL,
  edge_cents REAL NOT NULL,
  kelly_fraction REAL NOT NULL,
  recommended_size REAL NOT NULL,
  confidence REAL NOT NULL,
  executed INTEGER NOT NULL DEFAULT 0,
  rejected_reason TEXT,
  data_source TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_signals_city ON signals(city);
CREATE INDEX IF NOT EXISTS idx_signals_strategy ON signals(strategy);
CREATE INDEX IF NOT EXISTS idx_signals_executed ON signals(executed);
CREATE INDEX IF NOT EXISTS idx_signals_created_at ON signals(created_at);

-- ============================================================
-- Positions Table
-- Aggregated view of open/settled positions
-- ============================================================
CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  position_id TEXT NOT NULL UNIQUE,
  market_id TEXT NOT NULL,
  city TEXT NOT NULL,
  target_date TEXT NOT NULL,
  target_temp INTEGER NOT NULL,
  bucket_label TEXT,
  side TEXT NOT NULL,
  strategy TEXT NOT NULL,
  shares REAL NOT NULL,
  avg_entry_price REAL NOT NULL,
  total_cost REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  realized_pnl REAL,
  current_price REAL,
  unrealized_pnl REAL,
  price_updated_at TEXT,
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  settled_at TEXT,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_positions_city ON positions(city);
CREATE INDEX IF NOT EXISTS idx_positions_status ON positions(status);
CREATE INDEX IF NOT EXISTS idx_positions_target_date ON positions(target_date);
CREATE INDEX IF NOT EXISTS idx_positions_expires_at ON positions(expires_at);
CREATE INDEX IF NOT EXISTS idx_positions_settled_at ON positions(settled_at);

-- ============================================================
-- Forecast History Table
-- Historical forecast accuracy tracking for calibration
-- ============================================================
CREATE TABLE IF NOT EXISTS forecast_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  target_date TEXT NOT NULL,
  source TEXT NOT NULL,
  forecast_max REAL NOT NULL,
  forecast_min REAL,
  forecast_time TEXT NOT NULL,
  hours_before_settlement REAL NOT NULL,
  actual_max REAL,
  actual_source TEXT,
  error REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(city, target_date, source, forecast_time)
);

CREATE INDEX IF NOT EXISTS idx_forecast_history_city ON forecast_history(city);
CREATE INDEX IF NOT EXISTS idx_forecast_history_source ON forecast_history(source);
CREATE INDEX IF NOT EXISTS idx_forecast_history_target_date ON forecast_history(target_date);

-- ============================================================
-- City Calibration Table
-- Stores rolling bias and error metrics per city/source
-- ============================================================
CREATE TABLE IF NOT EXISTS city_calibration (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  source TEXT NOT NULL,
  rolling_bias REAL NOT NULL DEFAULT 0,
  rolling_mae REAL NOT NULL DEFAULT 2.0,
  rolling_rmse REAL NOT NULL DEFAULT 3.0,
  sample_count INTEGER NOT NULL DEFAULT 0,
  alpha REAL NOT NULL DEFAULT 0.15,
  last_updated TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(city, source)
);

CREATE INDEX IF NOT EXISTS idx_city_calibration_city ON city_calibration(city);

-- ============================================================
-- Portfolio Snapshots Table
-- Periodic snapshots of portfolio metrics for analytics
-- ============================================================
CREATE TABLE IF NOT EXISTS portfolio_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  total_capital REAL NOT NULL,
  deployed_capital REAL NOT NULL,
  available_capital REAL NOT NULL,
  open_positions INTEGER NOT NULL,
  total_trades INTEGER NOT NULL,
  win_count INTEGER NOT NULL,
  loss_count INTEGER NOT NULL,
  total_pnl REAL NOT NULL,
  win_rate REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_portfolio_snapshots_created_at ON portfolio_snapshots(created_at);

-- ============================================================
-- Source Divergence Table (P2-7)
-- Tracks WU (Polymarket) vs OM (Open-Meteo) temperature differences
-- per city, built from Polymarket settlement outcomes
-- ============================================================
CREATE TABLE IF NOT EXISTS source_divergence (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  target_date TEXT NOT NULL,
  bucket_label TEXT NOT NULL,
  pm_outcome TEXT NOT NULL,         -- 'yes' or 'no' (which token won)
  wu_inferred_temp REAL,            -- midpoint of winning bucket (WU proxy)
  om_actual_temp REAL,              -- Open-Meteo reported temperature
  divergence REAL,                  -- wu_inferred - om_actual
  settlement_source TEXT NOT NULL,  -- 'polymarket', 'open-meteo', 'simulation'
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(city, target_date, bucket_label)
);

CREATE INDEX IF NOT EXISTS idx_source_divergence_city ON source_divergence(city);
CREATE INDEX IF NOT EXISTS idx_source_divergence_target_date ON source_divergence(target_date);

-- ============================================================
-- BUY_YES Shadow Signals Table (Phase 1)
-- Records hypothetical BUY_YES signals for PM settlement validation
-- ============================================================
CREATE TABLE IF NOT EXISTS shadow_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  signal_id TEXT NOT NULL UNIQUE,
  market_id TEXT NOT NULL,
  city TEXT NOT NULL,
  target_date TEXT NOT NULL,
  bucket_label TEXT NOT NULL,
  target_temp INTEGER NOT NULL,
  unit TEXT NOT NULL DEFAULT 'C',
  strategy TEXT NOT NULL DEFAULT 'W3',
  side TEXT NOT NULL DEFAULT 'BUY_YES',
  yes_price REAL NOT NULL,
  forecast_prob REAL NOT NULL,
  edge_cents REAL NOT NULL,
  kelly_fraction REAL NOT NULL,
  hypothetical_size REAL NOT NULL,
  hypothetical_cost REAL NOT NULL,
  forecast_max REAL NOT NULL,
  forecast_sigma REAL NOT NULL,
  data_source TEXT,
  -- Settlement fields (filled after PM resolution)
  pm_outcome TEXT,                  -- 'yes_wins' or 'no_wins'
  is_win INTEGER,                   -- 1 if bucket matched, 0 if not
  hypothetical_pnl REAL,            -- calculated PnL
  settled_at TEXT,
  settlement_source TEXT,
  -- Liquidity snapshot
  yes_best_ask REAL,
  yes_best_bid REAL,
  yes_spread_cents REAL,
  yes_depth_dollars REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_shadow_signals_city ON shadow_signals(city);
CREATE INDEX IF NOT EXISTS idx_shadow_signals_target_date ON shadow_signals(target_date);
CREATE INDEX IF NOT EXISTS idx_shadow_signals_settled ON shadow_signals(is_win);
CREATE INDEX IF NOT EXISTS idx_shadow_signals_created_at ON shadow_signals(created_at);

-- ============================================================
-- Scan Cycles Table
-- One row per runCycle() invocation, anchors market snapshots
-- ============================================================
CREATE TABLE IF NOT EXISTS scan_cycles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cycle_id TEXT NOT NULL UNIQUE,
  started_at TEXT NOT NULL,
  events_found INTEGER NOT NULL DEFAULT 0,
  markets_snapshotted INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_scan_cycles_started_at ON scan_cycles(started_at);

-- ============================================================
-- Market Price Snapshots Table
-- Captures all market YES/NO prices per scan cycle for backtesting
-- ============================================================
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
);

CREATE INDEX IF NOT EXISTS idx_market_snapshots_cycle_id ON market_snapshots(cycle_id);
CREATE INDEX IF NOT EXISTS idx_market_snapshots_scanned_at ON market_snapshots(scanned_at);
CREATE INDEX IF NOT EXISTS idx_market_snapshots_market_id ON market_snapshots(market_id);
CREATE INDEX IF NOT EXISTS idx_market_snapshots_city_date ON market_snapshots(city, target_date);
