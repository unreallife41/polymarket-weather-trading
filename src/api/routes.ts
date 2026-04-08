// ============================================================
// Express REST API Routes
// Weather Trading System Dashboard API
// ============================================================

import express, { Request, Response } from 'express';
import cors from 'cors';
import path from 'path';
import logger, { listLogFiles, readLogFile, searchLogFile } from '../utils/logger';
import {
  getRecentSignals,
  getTodayTrades,
  getAllTrades,
  getTradesPage,
  getTradesByStrategy,
  getOpenPositions,
  getAllPositions,
  getPositionsByStatus,
  getPortfolioSnapshot,
  getPositionsByCity,
  getDailyPnl,
  getSettlementSummary,
  getSourceDivergenceAll,
  getCitySourceDivergence,
  getShadowSignals,
  getShadowSignalSummary,
  getDb,
  getMarketSnapshots,
  purgeOldMarketSnapshots,
} from '../database';
import { config } from '../config';
import { CITIES } from '../config/cities';

// System start time for uptime calculation
const startTime = Date.now();

/**
 * Create and configure Express app with all API routes
 */
export function createApp(): express.Application {
  const app = express();

  // Middleware
  app.use(cors());
  app.use(express.json());

  // ============================================================
  // System Status
  // ============================================================

  /**
   * GET /api/status
   * System status including trading mode, uptime, and version
   */
  app.get('/api/status', (req: Request, res: Response) => {
    try {
      const uptimeMs = Date.now() - startTime;
      const uptimeHours = Math.floor(uptimeMs / (1000 * 60 * 60));
      const uptimeMinutes = Math.floor((uptimeMs % (1000 * 60 * 60)) / (1000 * 60));

      res.json({
        status: 'ok',
        tradingMode: config.tradingMode,
        uptime: `${uptimeHours}h ${uptimeMinutes}m`,
        uptimeMs,
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        config: {
          bankroll: config.bankroll,
          scanIntervalMs: config.scanIntervalMs,
          forecastRefreshMs: config.forecastRefreshMs,
          scaleFactor: config.poly.scaleFactor,
        },
      });
    } catch (error) {
      logger.error('[API] Error in /api/status', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Portfolio
  // ============================================================

  /**
   * GET /api/portfolio
   * Current portfolio snapshot with capital, positions, and PnL
   */
  app.get('/api/portfolio', (req: Request, res: Response) => {
    try {
      const snapshot = getPortfolioSnapshot();
      res.json({
        success: true,
        data: snapshot,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/portfolio', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Signals
  // ============================================================

  /**
   * GET /api/signals
   * Recent trading signals with optional limit parameter
   */
  app.get('/api/signals', (req: Request, res: Response) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const signals = getRecentSignals(limit);

      res.json({
        success: true,
        count: signals.length,
        data: signals,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/signals', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Trades
  // ============================================================

  /**
   * GET /api/trades
   * Trades with pagination support.
   * Query params:
   *   scope=all|today (default: today)
   *   page=N (default: 1)
   *   pageSize=N (default: 50, max: 200)
   *   status=open|settled|settled_win|settled_loss
   *   strategy=W1|W2|W3
   *   city=CityName
   */
  app.get('/api/trades', (req: Request, res: Response) => {
    try {
      const scope = req.query.scope as string;
      const page = parseInt(req.query.page as string) || 1;
      const pageSize = parseInt(req.query.pageSize as string) || 50;

      // Paginated mode (scope=all with pagination)
      if (scope === 'all') {
        const result = getTradesPage({
          page,
          pageSize,
          status: req.query.status as string,
          strategy: req.query.strategy as string,
          city: req.query.city as string,
        });

        return res.json({
          success: true,
          count: result.trades.length,
          total: result.total,
          page: result.page,
          pageSize: result.pageSize,
          totalPages: result.totalPages,
          scope: 'all',
          data: result.trades,
          timestamp: new Date().toISOString(),
        });
      }

      // Default: today's trades
      const trades = getTodayTrades();
      res.json({
        success: true,
        count: trades.length,
        scope: 'today',
        data: trades,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/trades', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  /**
   * GET /api/trades/:strategy
   * Trades filtered by strategy (W1, W2, W3)
   */
  app.get('/api/trades/:strategy', (req: Request, res: Response) => {
    try {
      const strategy = (req.params.strategy as string).toUpperCase();

      if (!['W1', 'W2', 'W3'].includes(strategy)) {
        return res.status(400).json({
          error: 'Invalid strategy. Must be W1, W2, or W3'
        });
      }

      const trades = getTradesByStrategy(strategy);

      res.json({
        success: true,
        strategy,
        count: trades.length,
        data: trades,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/trades/:strategy', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Positions
  // ============================================================

  /**
   * GET /api/positions
   * Positions - defaults to open, use ?status=all for all positions
   */
  app.get('/api/positions', (req: Request, res: Response) => {
    try {
      const status = req.query.status as string;
      const limit = parseInt(req.query.limit as string) || 200;

      let positions;
      let filter: string;

      if (status === 'all') {
        positions = getAllPositions(limit);
        filter = 'all';
      } else if (status === 'settled_win' || status === 'settled_loss' || status === 'settled') {
        positions = getPositionsByStatus(status, limit);
        filter = status;
      } else {
        // Default: open positions
        positions = getOpenPositions();
        filter = 'open';
      }

      res.json({
        success: true,
        count: positions.length,
        filter,
        data: positions,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/positions', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  /**
   * GET /api/positions/:city
   * Positions filtered by city name
   */
  app.get('/api/positions/:city', (req: Request, res: Response) => {
    try {
      const city = req.params.city as string;

      // Validate city exists in config
      if (!(city in CITIES)) {
        return res.status(400).json({
          error: `Invalid city: ${city}. Check /api/cities for valid options.`
        });
      }

      const positions = getPositionsByCity(city);

      res.json({
        success: true,
        city,
        count: positions.length,
        data: positions,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/positions/:city', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Risk
  // ============================================================

  /**
   * GET /api/risk
   * Risk summary and exposure metrics
   */
  app.get('/api/risk', (req: Request, res: Response) => {
    try {
      // Get current positions and portfolio
      const positions = getOpenPositions();
      const portfolio = getPortfolioSnapshot();

      // Calculate exposure metrics
      const totalExposure = positions.reduce((sum, pos) => sum + pos.totalCost, 0);
      const cityExposure: Record<string, number> = {};

      positions.forEach(pos => {
        cityExposure[pos.city] = (cityExposure[pos.city] || 0) + pos.totalCost;
      });

      // Calculate daily loss
      const todayPnl = getDailyPnl();

      // Build risk summary
      const riskSummary = {
        totalExposure,
        maxTotalExposure: config.risk.maxTotalExposure,
        exposureUtilization: totalExposure / config.risk.maxTotalExposure,
        dailyPnl: todayPnl,
        maxDailyLoss: config.risk.maxDailyLoss,
        openPositions: positions.length,
        maxConcurrentPositions: config.risk.maxConcurrentPositions,
        positionUtilization: positions.length / config.risk.maxConcurrentPositions,
        cityExposure,
        maxCityExposure: config.risk.maxCityExposure,
        checks: {
          totalExposure: totalExposure <= config.risk.maxTotalExposure,
          dailyLoss: todayPnl >= -config.risk.maxDailyLoss,
          positionCount: positions.length <= config.risk.maxConcurrentPositions,
          cityLimits: Object.values(cityExposure).every(exp => exp <= config.risk.maxCityExposure),
        },
        status: 'ok',
      };

      // Set overall status
      const allChecksPassed = Object.values(riskSummary.checks).every(check => check);
      riskSummary.status = allChecksPassed ? 'ok' : 'warning';

      res.json({
        success: true,
        data: riskSummary,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/risk', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Cities
  // ============================================================

  /**
   * GET /api/cities
   * List of all configured cities
   */
  app.get('/api/cities', (req: Request, res: Response) => {
    try {
      const cityList = Object.entries(CITIES).map(([name, config]) => ({
        name,
        icao: config.icao,
        lat: config.lat,
        lon: config.lon,
        tz: config.tz,
        unit: config.unit,
        region: config.region,
        primarySource: config.primarySource,
        backupSource: config.backupSource,
      }));

      res.json({
        success: true,
        count: cityList.length,
        data: cityList,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/cities', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Settlement Summary
  // ============================================================

  /**
   * GET /api/settlements
   * Settlement summary grouped by target date
   */
  app.get('/api/settlements', (req: Request, res: Response) => {
    try {
      const summary = getSettlementSummary();
      res.json({
        success: true,
        count: summary.length,
        data: summary,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/settlements', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // PnL
  // ============================================================

  /**
   * GET /api/pnl
   * Daily PnL with optional date parameter (YYYY-MM-DD)
   */
  app.get('/api/pnl', (req: Request, res: Response) => {
    try {
      const date = req.query.date as string;
      const pnl = getDailyPnl(date);

      res.json({
        success: true,
        date: date || new Date().toISOString().split('T')[0],
        pnl,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/pnl', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Source Divergence (P2-7: WU-OM tracking)
  // ============================================================

  /**
   * GET /api/source-divergence
   * Returns all source divergence records (WU vs OM temperature gaps)
   */
  app.get('/api/source-divergence', (req: Request, res: Response) => {
    try {
      const limit = parseInt(req.query.limit as string) || 200;
      const records = getSourceDivergenceAll(limit);

      // Also compute per-city summary stats
      const cityStats: Record<string, any> = {};
      const citiesInRecords = [...new Set(records.map(r => r.city))];
      for (const city of citiesInRecords) {
        const stats = getCitySourceDivergence(city);
        if (stats) {
          cityStats[city] = stats;
        }
      }

      res.json({
        success: true,
        data: records,
        cityStats,
        count: records.length,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/source-divergence', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Shadow Signals (BUY_YES Phase 1)
  // ============================================================

  /**
   * GET /api/shadow-signals
   * BUY_YES shadow signals with performance summary
   */
  app.get('/api/shadow-signals', (req: Request, res: Response) => {
    try {
      const limit = parseInt(req.query.limit as string) || 100;
      const signals = getShadowSignals(limit);
      const summary = getShadowSignalSummary();

      res.json({
        success: true,
        summary,
        count: signals.length,
        data: signals,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/shadow-signals', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Health Check
  // ============================================================

  /**
   * GET /health
   * Basic health check endpoint
   */
  app.get('/health', (req: Request, res: Response) => {
    try {
      res.json({
        status: 'healthy',
        service: 'polymarket-weather-trading',
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /health', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Logs
  // ============================================================

  /**
   * GET /api/logs
   * List log files, optionally filtered by prefix
   */
  app.get('/api/logs', (req: Request, res: Response) => {
    try {
      const prefix = req.query.prefix as string | undefined;
      res.json({ success: true, files: listLogFiles(prefix || undefined) });
    } catch (error) {
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  /**
   * GET /api/logs/read/:filename
   * Read last N lines from a log file
   */
  app.get('/api/logs/read/:filename', (req: Request, res: Response) => {
    try {
      const filename = req.params.filename as string;
      if (!filename.endsWith('.log')) {
        return res.status(400).json({ error: 'Invalid log file' });
      }
      const lines = Math.min(parseInt(req.query.lines as string) || 500, 5000);
      res.json({ success: true, filename, lines: readLogFile(filename, lines) });
    } catch (error) {
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  /**
   * GET /api/logs/search/:filename
   * Search log file for keyword
   */
  app.get('/api/logs/search/:filename', (req: Request, res: Response) => {
    try {
      const filename = req.params.filename as string;
      if (!filename.endsWith('.log')) {
        return res.status(400).json({ error: 'Invalid log file' });
      }
      const keyword = req.query.keyword as string || '';
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 500);
      if (!keyword) {
        return res.status(400).json({ error: 'keyword query parameter required' });
      }
      res.json({
        success: true,
        filename,
        keyword,
        lines: searchLogFile(filename, keyword, limit),
      });
    } catch (error) {
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Market Snapshots (Backtesting Data)
  // ============================================================

  /**
   * GET /api/market-snapshots
   * Query historical market price snapshots for backtesting.
   * Supports: city, targetDate, marketId, cycleId, from, to, limit, offset
   */
  app.get('/api/market-snapshots', (req: Request, res: Response) => {
    try {
      const result = getMarketSnapshots({
        city:       req.query.city       as string | undefined,
        targetDate: req.query.targetDate as string | undefined,
        marketId:   req.query.marketId   as string | undefined,
        cycleId:    req.query.cycleId    as string | undefined,
        fromTime:   req.query.from       as string | undefined,
        toTime:     req.query.to         as string | undefined,
        limit:      parseInt(req.query.limit  as string) || 1000,
        offset:     parseInt(req.query.offset as string) || 0,
      });

      res.json({
        success: true,
        total: result.total,
        count: result.rows.length,
        data: result.rows,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/market-snapshots', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  /**
   * GET /api/market-snapshots/price-history
   * Price time-series for a single market (YES/NO over time).
   * Required: marketId. Optional: from, to, limit
   */
  app.get('/api/market-snapshots/price-history', (req: Request, res: Response) => {
    try {
      const marketId = req.query.marketId as string;
      if (!marketId) {
        return res.status(400).json({ error: 'marketId query parameter required' });
      }

      const result = getMarketSnapshots({
        marketId,
        fromTime: req.query.from as string | undefined,
        toTime:   req.query.to   as string | undefined,
        limit:    parseInt(req.query.limit as string) || 2000,
      });

      const series = result.rows.map((r: any) => ({
        scannedAt:  r.scanned_at,
        yesPrice:   r.yes_price,
        noPrice:    r.no_price,
        volume:     r.volume,
        liquidity:  r.liquidity,
      }));

      res.json({
        success: true,
        marketId,
        total: result.total,
        count: series.length,
        data: series,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/market-snapshots/price-history', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  /**
   * POST /api/market-snapshots/purge
   * Manually trigger data retention purge. Query: days=N (default 30)
   */
  app.post('/api/market-snapshots/purge', (req: Request, res: Response) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const purged = purgeOldMarketSnapshots(days);
      logger.info('[API] Manual market snapshot purge', { days, purged });
      res.json({ success: true, purged, retentionDays: days, timestamp: new Date().toISOString() });
    } catch (error) {
      logger.error('[API] Error in /api/market-snapshots/purge', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Data Management
  // ============================================================

  /**
   * POST /api/data/reset
   * Reset all trading data (positions, trades, signals, snapshots)
   * Preserves calibration and forecast history
   */
  app.post('/api/data/reset', (req: Request, res: Response) => {
    try {
      const db = getDb();
      const confirm = req.query.confirm as string;
      if (confirm !== 'yes') {
        return res.status(400).json({
          error: 'Add ?confirm=yes to confirm data reset',
          warning: 'This will delete all positions, trades, and signals',
        });
      }

      db.exec('DELETE FROM positions');
      db.exec('DELETE FROM trades');
      db.exec('DELETE FROM signals');
      db.exec('DELETE FROM portfolio_snapshots');

      logger.warn('[API] Database reset: cleared positions, trades, signals, snapshots');
      res.json({
        success: true,
        message: 'Trading data reset. Calibration and forecast history preserved.',
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('[API] Error in /api/data/reset', { error: (error as Error).message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ============================================================
  // Dashboard Static Files (production)
  // ============================================================

  const dashboardPath = path.resolve(__dirname, '../../dashboard/dist');
  app.use(express.static(dashboardPath));

  // SPA fallback: non-API routes serve index.html
  app.get('*', (req: Request, res: Response) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Endpoint not found' });
    }
    res.sendFile(path.join(dashboardPath, 'index.html'));
  });

  return app;
}
