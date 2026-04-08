#!/usr/bin/env npx tsx
/**
 * Import Historical Polymarket Weather Market Price Data
 *
 * Fetches all weather temperature market events from Gamma API,
 * then pulls price history for each market's YES token from CLOB API,
 * and inserts into the local market_snapshots table for backtesting.
 *
 * Usage: npx tsx scripts/import-historical-prices.ts [--dry-run] [--limit N]
 */

import { initDatabase, insertScanCycle, getDb } from '../src/database';
import logger from '../src/utils/logger';
import { randomUUID } from 'crypto';
import path from 'path';

const GAMMA_API = 'https://gamma-api.polymarket.com';
const CLOB_API = 'https://clob.polymarket.com';
const PAGE_SIZE = 200;
const RATE_LIMIT_MS = 300; // delay between CLOB API calls

interface GammaEvent {
  id: string;
  title: string;
  slug: string;
  endDate: string;
  closed: boolean;
  markets: string | GammaMarket[];
}

interface GammaMarket {
  id: string;
  question: string;
  conditionId: string;
  slug: string;
  clobTokenIds: string | string[];
  outcomePrices: string | string[];
  volume: number;
  liquidity: number;
  active: boolean;
  closed: boolean;
  endDate: string;
}

interface PricePoint {
  t: number; // unix timestamp
  p: number; // price 0-1
}

// Parse city and date from event title like "Highest temperature in NYC on April 8?"
function parseEventTitle(title: string): { city: string; targetDate: string } | null {
  const match = title.match(/highest temperature in (.+?) on (.+?)\??$/i);
  if (!match) return null;

  const city = match[1].trim();
  const dateStr = match[2].trim();

  // Parse "April 8" → "2026-04-08"
  const months: Record<string, string> = {
    'january': '01', 'february': '02', 'march': '03', 'april': '04',
    'may': '05', 'june': '06', 'july': '07', 'august': '08',
    'september': '09', 'october': '10', 'november': '11', 'december': '12',
  };

  const dateParts = dateStr.toLowerCase().split(' ');
  if (dateParts.length !== 2) return null;

  const month = months[dateParts[0]];
  const day = dateParts[1].padStart(2, '0');
  if (!month) return null;

  return { city, targetDate: `2026-${month}-${day}` };
}

// Parse bucket from market question
function parseBucket(question: string): { label: string; type: string; low: number; high: number; unit: string } | null {
  // "Will the highest temperature in NYC be 68°F or below on May 3?"
  const orBelow = question.match(/be (\d+)°([FC]) or below/i);
  if (orBelow) {
    return {
      label: `${orBelow[1]}°${orBelow[2]} or below`,
      type: 'lower_bound',
      low: -Infinity,
      high: parseInt(orBelow[1]),
      unit: orBelow[2].toUpperCase(),
    };
  }

  // "Will the highest temperature in NYC be 80°F or higher on May 3?"
  const orHigher = question.match(/be (\d+)°([FC]) or higher/i);
  if (orHigher) {
    return {
      label: `${orHigher[1]}°${orHigher[2]} or higher`,
      type: 'upper_bound',
      low: parseInt(orHigher[1]),
      high: Infinity,
      unit: orHigher[2].toUpperCase(),
    };
  }

  // "Will the highest temperature in NYC be between 68-69°F on May 3?"
  const range = question.match(/between (\d+)-(\d+)°([FC])/i);
  if (range) {
    return {
      label: `${range[1]}-${range[2]}°${range[3]}`,
      type: 'range',
      low: parseInt(range[1]),
      high: parseInt(range[2]),
      unit: range[3].toUpperCase(),
    };
  }

  // "Will the highest temperature in Warsaw be 10°C on April 8?"
  const single = question.match(/be (\d+)°([FC]) on/i);
  if (single) {
    return {
      label: `${single[1]}°${single[2]}`,
      type: 'single',
      low: parseInt(single[1]),
      high: parseInt(single[1]),
      unit: single[2].toUpperCase(),
    };
  }

  return null;
}

async function fetchJSON(url: string): Promise<any> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
  return resp.json();
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchAllWeatherEvents(): Promise<GammaEvent[]> {
  const allEvents: GammaEvent[] = [];
  let offset = 0;

  while (true) {
    console.log(`  Fetching events offset=${offset}...`);
    const events: GammaEvent[] = await fetchJSON(
      `${GAMMA_API}/events?tag_slug=weather&limit=${PAGE_SIZE}&offset=${offset}&order=endDate&ascending=false`
    );

    const tempEvents = events.filter(e =>
      e.title.toLowerCase().includes('highest temperature')
    );

    allEvents.push(...tempEvents);

    if (events.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
    await sleep(200);
  }

  return allEvents;
}

async function fetchPriceHistory(tokenId: string): Promise<PricePoint[]> {
  try {
    const data = await fetchJSON(
      `${CLOB_API}/prices-history?market=${tokenId}&interval=max&fidelity=1`
    );
    return data.history || [];
  } catch {
    return [];
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const limitIdx = args.indexOf('--limit');
  const eventLimit = limitIdx >= 0 ? parseInt(args[limitIdx + 1]) : Infinity;

  console.log('=== Polymarket Historical Weather Price Import ===');
  console.log(`Mode: ${dryRun ? 'DRY RUN' : 'LIVE IMPORT'}`);
  if (eventLimit < Infinity) console.log(`Event limit: ${eventLimit}`);

  // Initialize database
  if (!dryRun) {
    const dbPath = path.resolve(__dirname, '../data/weather-trading.db');
    initDatabase(dbPath);
    console.log(`Database: ${dbPath}`);
  }

  // Step 1: Fetch all weather temperature events
  console.log('\n[Step 1] Fetching weather events from Gamma API...');
  const events = await fetchAllWeatherEvents();
  console.log(`  Found ${events.length} temperature events`);

  // Step 2: Process each event
  console.log('\n[Step 2] Fetching price history for each market...');

  const db = dryRun ? null : getDb();
  const insertStmt = db?.prepare(`
    INSERT OR IGNORE INTO market_snapshots (
      cycle_id, scanned_at, event_id, market_id, condition_id,
      yes_token_id, no_token_id, city, target_date,
      bucket_label, bucket_type, bucket_low, bucket_high, unit,
      yes_price, no_price, volume, liquidity, active, end_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let totalPoints = 0;
  let totalMarkets = 0;
  let skippedMarkets = 0;
  let processedEvents = 0;

  for (const event of events.slice(0, eventLimit)) {
    const parsed = parseEventTitle(event.title);
    if (!parsed) {
      console.log(`  SKIP: Cannot parse "${event.title}"`);
      continue;
    }

    const markets: GammaMarket[] = typeof event.markets === 'string'
      ? JSON.parse(event.markets)
      : event.markets;

    processedEvents++;
    let eventPoints = 0;

    for (const market of markets) {
      const bucket = parseBucket(market.question);
      if (!bucket) {
        skippedMarkets++;
        continue;
      }

      const tokens: string[] = typeof market.clobTokenIds === 'string'
        ? JSON.parse(market.clobTokenIds)
        : market.clobTokenIds;

      if (!tokens || tokens.length < 2) {
        skippedMarkets++;
        continue;
      }

      const yesToken = tokens[0];
      const noToken = tokens[1];

      // Fetch YES token price history
      const history = await fetchPriceHistory(yesToken);
      await sleep(RATE_LIMIT_MS);

      if (history.length === 0) {
        skippedMarkets++;
        continue;
      }

      totalMarkets++;
      eventPoints += history.length;

      if (!dryRun && insertStmt) {
        // Create one cycle per price point (historical import uses 'hist-' prefix)
        const insertMany = db!.transaction((points: PricePoint[]) => {
          for (const point of points) {
            const scannedAt = new Date(point.t * 1000).toISOString();
            const cycleId = `hist-${event.id}-${market.id}-${point.t}`;

            insertStmt.run(
              cycleId,
              scannedAt,
              event.id.toString(),
              market.id.toString(),
              market.conditionId,
              yesToken,
              noToken,
              parsed.city,
              parsed.targetDate,
              bucket.label,
              bucket.type,
              bucket.low === -Infinity ? -999 : bucket.low,
              bucket.high === Infinity ? 999 : bucket.high,
              bucket.unit,
              point.p,           // yes_price
              1 - point.p,       // no_price (complement)
              market.volume || 0,
              market.liquidity || 0,
              market.active ? 1 : 0,
              market.endDate || null,
            );
          }
        });

        insertMany(history);
      }

      totalPoints += history.length;
    }

    if (processedEvents % 10 === 0 || eventPoints > 0) {
      console.log(
        `  [${processedEvents}/${Math.min(events.length, eventLimit)}] ` +
        `${parsed.city} ${parsed.targetDate}: ${eventPoints} price points from ${markets.length} markets`
      );
    }
  }

  console.log('\n=== Import Summary ===');
  console.log(`Events processed: ${processedEvents}`);
  console.log(`Markets with data: ${totalMarkets}`);
  console.log(`Markets skipped (no data): ${skippedMarkets}`);
  console.log(`Total price points: ${totalPoints}`);
  console.log(`Mode: ${dryRun ? 'DRY RUN (nothing written)' : 'IMPORTED TO DB'}`);

  if (!dryRun && db) {
    const count = (db.prepare('SELECT COUNT(*) as c FROM market_snapshots WHERE cycle_id LIKE ?').get('hist-%') as any)?.c || 0;
    console.log(`Historical snapshots in DB: ${count}`);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
