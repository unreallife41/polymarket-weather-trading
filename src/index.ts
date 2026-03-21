// ============================================================
// Polymarket Weather Trading System - Entry Point
// ============================================================

import { config } from './config';
import { initDatabase, closeDb } from './database';
import { createApp } from './api/routes';
import { initWebSocket } from './api/WSServer';
import { startEngine } from './core/WeatherEngine';
import http from 'http';

const startTime = Date.now();

async function main() {
  console.log('='.repeat(60));
  console.log('  Polymarket Weather Trading System');
  console.log(`  Mode: ${config.tradingMode}`);
  console.log(`  Bankroll: $${config.bankroll}`);
  console.log('='.repeat(60));

  // 1. Initialize database
  console.log('[Boot] Initializing database...');
  initDatabase(config.dbPath);

  // 2. Create Express app
  console.log('[Boot] Starting HTTP server...');
  const app = createApp();
  const server = http.createServer(app);

  // 3. Initialize WebSocket
  console.log('[Boot] Initializing WebSocket...');
  initWebSocket(server);

  // 4. Start HTTP server
  server.listen(config.port, () => {
    console.log(`[Boot] Server listening on port ${config.port}`);
    console.log(`[Boot] Dashboard: http://localhost:${config.port}/api/status`);
  });

  // 5. Start trading engine
  console.log('[Boot] Starting weather trading engine...');
  startEngine();

  console.log('[Boot] System fully operational');
  console.log(`[Boot] Startup completed in ${Date.now() - startTime}ms`);

  // Graceful shutdown
  const shutdown = () => {
    console.log('\n[Shutdown] Graceful shutdown initiated...');
    closeDb();
    server.close(() => {
      console.log('[Shutdown] Server closed');
      process.exit(0);
    });
    // Force exit after 5 seconds
    setTimeout(() => process.exit(1), 5000);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[Fatal] Startup failed:', err);
  process.exit(1);
});

export { startTime };
