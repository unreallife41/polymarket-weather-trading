// ============================================================
// WebSocket Server
// Real-time updates for weather trading dashboard
// ============================================================

import { WebSocketServer, WebSocket } from 'ws';
import { Server } from 'http';
import logger from '../utils/logger';
import { WSMessage } from '../types';

// ============================================================
// Global State
// ============================================================

let wss: WebSocketServer | null = null;
const clients = new Set<WebSocket>();

// Heartbeat interval (30 seconds)
const HEARTBEAT_INTERVAL = 30000;
let heartbeatTimer: NodeJS.Timeout | null = null;

// ============================================================
// WebSocket Server Initialization
// ============================================================

/**
 * Initialize WebSocket server attached to HTTP server
 * @param server - HTTP server instance
 * @returns WebSocketServer instance
 */
export function initWebSocket(server: Server): WebSocketServer {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    logger.info('[WS] Client connected');
    clients.add(ws);

    // Send welcome message
    const welcomeMessage: WSMessage = {
      type: 'status',
      data: {
        message: 'Connected to Polymarket Weather Trading System',
        timestamp: new Date().toISOString(),
      },
      timestamp: new Date().toISOString(),
    };

    ws.send(JSON.stringify(welcomeMessage));

    // Handle incoming messages
    ws.on('message', (data: Buffer) => {
      try {
        const message = JSON.parse(data.toString());
        logger.info('[WS] Received message', { type: message.type });

        // Echo back for now (can add command handling later)
        if (message.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
        }
      } catch (error) {
        logger.error('[WS] Error parsing message', { error: (error as Error).message });
      }
    });

    // Handle pong responses for heartbeat
    ws.on('pong', () => {
      // Client is alive
      (ws as any).isAlive = true;
    });

    // Handle client disconnect
    ws.on('close', () => {
      logger.info('[WS] Client disconnected');
      clients.delete(ws);
    });

    // Handle errors
    ws.on('error', (error) => {
      logger.error('[WS] WebSocket error', { error: (error as Error).message });
      clients.delete(ws);
    });

    // Mark client as alive
    (ws as any).isAlive = true;
  });

  // Start heartbeat to detect dead connections
  startHeartbeat();

  logger.info('[WS] WebSocket server initialized');
  return wss;
}

/**
 * Start heartbeat to detect dead connections
 */
function startHeartbeat(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
  }

  heartbeatTimer = setInterval(() => {
    clients.forEach((ws) => {
      if ((ws as any).isAlive === false) {
        // Client didn't respond to ping, terminate
        logger.info('[WS] Terminating dead connection');
        clients.delete(ws);
        return ws.terminate();
      }

      // Mark as not alive and send ping
      (ws as any).isAlive = false;
      ws.ping();
    });
  }, HEARTBEAT_INTERVAL);
}

/**
 * Stop heartbeat timer
 */
function stopHeartbeat(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

// ============================================================
// Broadcasting Functions
// ============================================================

/**
 * Broadcast message to all connected clients
 * @param message - WSMessage to broadcast
 */
export function broadcast(message: WSMessage): void {
  if (!wss || clients.size === 0) {
    return;
  }

  const payload = JSON.stringify(message);
  let successCount = 0;
  let errorCount = 0;

  clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(payload);
        successCount++;
      } catch (error) {
        logger.error('[WS] Error sending to client', { error: (error as Error).message });
        errorCount++;
      }
    }
  });

  if (successCount > 0) {
    logger.info('[WS] Broadcasted message', { type: message.type, clientCount: successCount });
  }
  if (errorCount > 0) {
    logger.error('[WS] Failed to send to clients', { failedCount: errorCount });
  }
}

/**
 * Broadcast new trading signal
 * @param signal - Trading signal data
 */
export function broadcastSignal(signal: any): void {
  const message: WSMessage = {
    type: 'signal',
    data: signal,
    timestamp: new Date().toISOString(),
  };
  broadcast(message);
}

/**
 * Broadcast new trade execution
 * @param trade - Trade record data
 */
export function broadcastTrade(trade: any): void {
  const message: WSMessage = {
    type: 'trade',
    data: trade,
    timestamp: new Date().toISOString(),
  };
  broadcast(message);
}

/**
 * Broadcast portfolio update
 * @param snapshot - Portfolio snapshot data
 */
export function broadcastPortfolio(snapshot: any): void {
  const message: WSMessage = {
    type: 'portfolio',
    data: snapshot,
    timestamp: new Date().toISOString(),
  };
  broadcast(message);
}

/**
 * Broadcast position update
 * @param position - Position data
 */
export function broadcastPositionUpdate(position: any): void {
  const message: WSMessage = {
    type: 'position_update',
    data: position,
    timestamp: new Date().toISOString(),
  };
  broadcast(message);
}

/**
 * Broadcast weather forecast update
 * @param forecast - Forecast data
 */
export function broadcastForecast(forecast: any): void {
  const message: WSMessage = {
    type: 'forecast',
    data: forecast,
    timestamp: new Date().toISOString(),
  };
  broadcast(message);
}

/**
 * Broadcast error message
 * @param error - Error information
 */
export function broadcastError(error: any): void {
  const message: WSMessage = {
    type: 'error',
    data: error,
    timestamp: new Date().toISOString(),
  };
  broadcast(message);
}

/**
 * Broadcast system status update
 * @param status - Status information
 */
export function broadcastStatus(status: any): void {
  const message: WSMessage = {
    type: 'status',
    data: status,
    timestamp: new Date().toISOString(),
  };
  broadcast(message);
}

// ============================================================
// Utility Functions
// ============================================================

/**
 * Get number of connected clients
 * @returns Number of active WebSocket connections
 */
export function getConnectionCount(): number {
  return clients.size;
}

/**
 * Close WebSocket server and clean up
 */
export function closeWebSocket(): void {
  stopHeartbeat();

  if (wss) {
    // Close all client connections
    clients.forEach((client) => {
      try {
        client.close();
      } catch (error) {
        logger.error('[WS] Error closing client', { error: (error as Error).message });
      }
    });
    clients.clear();

    // Close server
    wss.close(() => {
      logger.info('[WS] WebSocket server closed');
    });
    wss = null;
  }
}

// ============================================================
// Export
// ============================================================

export default {
  initWebSocket,
  broadcast,
  broadcastSignal,
  broadcastTrade,
  broadcastPortfolio,
  broadcastPositionUpdate,
  broadcastForecast,
  broadcastError,
  broadcastStatus,
  getConnectionCount,
  closeWebSocket,
};
