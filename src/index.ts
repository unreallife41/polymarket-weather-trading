// ============================================================
// Polymarket Weather Trading System - Entry Point
// ============================================================

import 'dotenv/config';  // Load .env file before any config reads
import { config } from './config';
import { initDatabase, closeDb } from './database';
import { createApp } from './api/routes';
import { initWebSocket } from './api/WSServer';
import { startEngine } from './core/WeatherEngine';
import logger from './utils/logger';
import http from 'http';

const startTime = Date.now();

async function main() {
  logger.info('='.repeat(60));
  logger.info('  Polymarket Weather Trading System');
  logger.info(`  Mode: ${config.tradingMode}`);
  logger.info(`  Bankroll: $${config.bankroll}`);
  logger.info(`  OpenWeather API: ${config.weather.openweatherApiKey ? 'configured' : 'NOT configured'}`);
  logger.info(`  Min Position Size: $${config.sizing.minPositionSize}`);
  logger.info(`  Max Positions: ${config.risk.maxConcurrentPositions}`);
  logger.info(`  Node.js: ${process.version}`);
  logger.info('='.repeat(60));

  // 1. Initialize database
  logger.info('[Boot] Initializing database...');
  initDatabase(config.dbPath);

  // 2. Create Express app
  logger.info('[Boot] Starting HTTP server...');
  const app = createApp();
  const server = http.createServer(app);

  // 3. Initialize WebSocket
  logger.info('[Boot] Initializing WebSocket...');
  initWebSocket(server);

  // 4. Start HTTP server
  server.listen(config.port, () => {
    logger.info(`[Boot] Server listening on port ${config.port}`);
    logger.info(`[Boot] Dashboard: http://localhost:${config.port}/api/status`);
  });

  // 5. Start trading engine
  logger.info('[Boot] Starting weather trading engine...');
  startEngine();

  logger.info('[Boot] System fully operational');
  logger.info(`[Boot] Startup completed in ${Date.now() - startTime}ms`);

  // Graceful shutdown
  const shutdown = () => {
    logger.info('\n[Shutdown] Graceful shutdown initiated...');
    closeDb();
    server.close(() => {
      logger.info('[Shutdown] Server closed');
      process.exit(0);
    });
    // Force exit after 5 seconds
    setTimeout(() => process.exit(1), 5000);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.error('[Fatal] Startup failed', { error: err.message });
  process.exit(1);
});

export { startTime };
