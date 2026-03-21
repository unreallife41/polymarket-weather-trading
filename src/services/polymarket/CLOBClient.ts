// ============================================================
// Polymarket CLOB API Client - Order Book & Execution
// ============================================================

import logger from '../../utils/logger';
import { OrderBook, OrderBookLevel, TradeSide } from '../../types';
import { config } from '../../config';

interface CLOBOrderBookResponse {
  market: string;
  asset_id: string;
  bids: Array<{ price: string; size: string }>;
  asks: Array<{ price: string; size: string }>;
  timestamp?: number;
}

interface BestPrices {
  bestBid: number;
  bestAsk: number;
}

interface SimulatedFill {
  price: number;
  size: number;
  fee: number;
  shares: number;
}

/**
 * Fetch order book for a given token ID from CLOB API.
 */
export async function getOrderBook(tokenId: string): Promise<OrderBook | null> {
  try {
    const url = `${config.clobApiUrl}/book?token_id=${tokenId}`;
    const response = await fetch(url);

    if (!response.ok) {
      // 404 is expected for future-dated markets that don't have CLOB books yet
      const level = response.status === 404 ? 'debug' : 'warn';
      logger[level]('[CLOB] Failed to fetch order book', { tokenId, status: response.status });
      return null;
    }

    const data = await response.json() as CLOBOrderBookResponse;

    // Parse bids and asks
    const bids: OrderBookLevel[] = data.bids.map((b) => ({
      price: parseFloat(b.price),
      size: parseFloat(b.size),
    }));

    const asks: OrderBookLevel[] = data.asks.map((a) => ({
      price: parseFloat(a.price),
      size: parseFloat(a.size),
    }));

    // Determine last trade price (use mid if not available)
    let lastTradePrice = 0.5;
    if (bids.length > 0 && asks.length > 0) {
      lastTradePrice = (bids[0].price + asks[0].price) / 2;
    } else if (bids.length > 0) {
      lastTradePrice = bids[0].price;
    } else if (asks.length > 0) {
      lastTradePrice = asks[0].price;
    }

    const bidDepth = bids.reduce((sum, b) => sum + b.size, 0);
    const askDepth = asks.reduce((sum, a) => sum + a.size, 0);
    const spread = (bids.length > 0 && asks.length > 0)
      ? (asks[0].price - bids[0].price) : null;

    logger.debug('[clob][book] Order book fetched', {
      tokenId: tokenId.slice(0, 12) + '...',
      bidLevels: bids.length, askLevels: asks.length,
      bestBid: bids.length > 0 ? bids[0].price.toFixed(3) : 'none',
      bestAsk: asks.length > 0 ? asks[0].price.toFixed(3) : 'none',
      spread: spread !== null ? spread.toFixed(3) : 'n/a',
      bidDepth: bidDepth.toFixed(2), askDepth: askDepth.toFixed(2),
      mid: lastTradePrice.toFixed(3),
    });

    const orderBook: OrderBook = {
      market: data.market,
      assetId: data.asset_id,
      bids,
      asks,
      minOrderSize: 1, // Default minimum
      tickSize: 0.01,   // Default tick
      negRisk: false,   // Default
      lastTradePrice,
    };

    return orderBook;
  } catch (error) {
    logger.error('[CLOB] Error fetching order book', { tokenId, error: (error as Error).message });
    return null;
  }
}

/**
 * Get best bid and ask prices for a token.
 */
export async function getBestPrices(tokenId: string): Promise<BestPrices | null> {
  const orderBook = await getOrderBook(tokenId);
  if (!orderBook) return null;

  const bestBid = orderBook.bids.length > 0 ? orderBook.bids[0].price : 0;
  const bestAsk = orderBook.asks.length > 0 ? orderBook.asks[0].price : 1;

  return { bestBid, bestAsk };
}

/**
 * Simulate an order execution for testing/simulation mode.
 * Returns mock fill with realistic fees.
 *
 * @param side - Trade side (BUY_YES, BUY_NO, etc.)
 * @param price - Execution price (0-1)
 * @param size - Position size in USD
 */
export function simulateOrder(
  side: TradeSide,
  price: number,
  size: number
): SimulatedFill {
  // Calculate shares based on side
  let shares: number;
  let cost: number;

  if (side === 'BUY_YES' || side === 'BUY_NO') {
    // Buying: cost = shares * price
    // Given size (total cost), shares = size / price
    cost = size;
    shares = size / price;
  } else {
    // Selling: proceeds = shares * (1 - price) for YES, shares * price for NO
    // For simplicity in simulation, treat as inverse of buying
    cost = size;
    shares = size / (1 - price);
  }

  // Polymarket fee: fee_rate = 0.25 * (p * (1-p))^2
  // Scales with price distance from 0.50 - near-certain outcomes pay minimal fees
  const feeRate = 0.25 * Math.pow(price * (1 - price), 2);
  const fee = cost * feeRate;

  logger.debug('[clob][sim] Order simulated', {
    side, price: price.toFixed(3), size: cost.toFixed(2),
    shares: shares.toFixed(2), fee: fee.toFixed(3),
    effectivePrice: (cost / shares).toFixed(4),
  });

  return {
    price,
    size: cost,
    fee,
    shares,
  };
}

/**
 * Check if trading mode is simulation.
 */
export function isSimulationMode(): boolean {
  return config.tradingMode === 'simulation';
}

/**
 * Placeholder for future live trading integration.
 * Will use @polymarket/clob-client SDK in Phase 2.
 */
export function placeLiveOrder(
  _tokenId: string,
  _side: TradeSide,
  _price: number,
  _size: number
): Promise<never> {
  throw new Error('[CLOB] Live trading not yet implemented. Use simulation mode.');
}
