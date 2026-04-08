/**
 * Independent Backtest Script
 *
 * Uses market_snapshots (531万条历史价格数据) to independently verify
 * the strategist's parameter optimization backtest results.
 *
 * Approach:
 * 1. Identify all settled markets from price snapshots (yes_price → 0 or 1)
 * 2. For each settled market, determine the settlement outcome (YES won / NO won)
 * 3. Simulate BUY_NO entries at various observed prices
 * 4. Apply different parameter filters (minNoPrice, city blacklist, bucket type)
 * 5. Compare results with strategist's report
 *
 * Data source: market_snapshots table (hist-* cycle IDs from CLOB prices-history)
 * Cross-validation: production API settled positions (327W + 182L = 509 total)
 */

import Database from 'better-sqlite3';
import * as path from 'path';
import * as fs from 'fs';

const DB_PATH = path.join(__dirname, '..', 'data', 'weather-trading.db');
const db = new Database(DB_PATH, { readonly: true });

// ─── Types ───────────────────────────────────────────────────────────────

interface MarketSettlement {
  marketId: string;
  city: string;
  targetDate: string;
  bucketLabel: string;
  bucketType: string;
  bucketLow: number | null;
  bucketHigh: number | null;
  unit: string;
  yesWon: boolean;        // true = YES won (bad for BUY_NO)
  finalYesPrice: number;
  firstYesPrice: number;
  firstScanTime: string;
  lastScanTime: string;
  pricePoints: number;
}

interface SimulatedTrade {
  marketId: string;
  city: string;
  targetDate: string;
  bucketLabel: string;
  bucketType: string;
  unit: string;
  entryNoPrice: number;   // NO price at simulated entry
  entryYesPrice: number;   // YES price at simulated entry
  entryTime: string;
  yesWon: boolean;
  pnl: number;            // per $1 of NO shares
  cost: number;           // simulated $5 cap
}

// ─── Configuration ───────────────────────────────────────────────────────

const POSITION_CAP = 5.0;  // $5 per position

// Current blacklist (7 cities)
const CURRENT_BLACKLIST = new Set([
  'Seoul', 'Shanghai', 'Chengdu', 'Chicago', 'Dallas', 'Madrid', 'Atlanta'
]);

// Proposed blacklist (9 cities)
const PROPOSED_BLACKLIST = new Set([
  ...CURRENT_BLACKLIST, 'London', 'Singapore'
]);

// ─── Step 1: Identify Settled Markets ────────────────────────────────────

function identifySettledMarkets(): MarketSettlement[] {
  console.log('\n[Step 1] Identifying settled markets from price snapshots...');

  // Get all markets with their first and last price snapshots
  // A market is "settled" if its last yes_price is near 0 or near 1
  const query = `
    SELECT
      market_id,
      city,
      target_date,
      bucket_label,
      bucket_type,
      bucket_low,
      bucket_high,
      unit,
      MIN(yes_price) as min_yes,
      MAX(yes_price) as max_yes,
      COUNT(*) as price_points
    FROM market_snapshots
    WHERE cycle_id LIKE 'hist-%'
      AND target_date <= '2026-04-07'  -- Only dates that should be settled
    GROUP BY market_id
    HAVING price_points >= 3  -- Need minimum data points
  `;

  const markets = db.prepare(query).all() as any[];
  console.log(`  Found ${markets.length} markets with hist- data`);

  // For each market, get the last price to determine settlement
  const getLastPrice = db.prepare(`
    SELECT yes_price, scanned_at
    FROM market_snapshots
    WHERE cycle_id LIKE 'hist-%' AND market_id = ?
    ORDER BY scanned_at DESC LIMIT 1
  `);

  const getFirstPrice = db.prepare(`
    SELECT yes_price, scanned_at
    FROM market_snapshots
    WHERE cycle_id LIKE 'hist-%' AND market_id = ?
    ORDER BY scanned_at ASC LIMIT 1
  `);

  const settled: MarketSettlement[] = [];
  let yesWins = 0, noWins = 0, unsettled = 0;

  for (const m of markets) {
    const last = getLastPrice.get(m.market_id) as any;
    const first = getFirstPrice.get(m.market_id) as any;

    if (!last || !first) continue;

    // Settlement detection: final price near 0 or 1
    const finalPrice = last.yes_price;
    let yesWon: boolean | null = null;

    if (finalPrice >= 0.95) {
      yesWon = true;
      yesWins++;
    } else if (finalPrice <= 0.05) {
      yesWon = false;
      noWins++;
    } else {
      unsettled++;
      continue; // Can't determine settlement
    }

    settled.push({
      marketId: m.market_id,
      city: m.city,
      targetDate: m.target_date,
      bucketLabel: m.bucket_label,
      bucketType: m.bucket_type,
      bucketLow: m.bucket_low,
      bucketHigh: m.bucket_high,
      unit: m.unit,
      yesWon,
      finalYesPrice: finalPrice,
      firstYesPrice: first.yes_price,
      firstScanTime: first.scanned_at,
      lastScanTime: last.scanned_at,
      pricePoints: m.price_points,
    });
  }

  console.log(`  Settled: ${settled.length} (YES won: ${yesWins}, NO won: ${noWins})`);
  console.log(`  Unsettled/ambiguous: ${unsettled}`);

  return settled;
}

// ─── Step 2: Simulate BUY_NO Trades ─────────────────────────────────────

function simulateTrades(settlements: MarketSettlement[]): SimulatedTrade[] {
  console.log('\n[Step 2] Simulating BUY_NO entries from price history...');

  // For each settled market, find the "typical entry window"
  // BUY_NO strategy enters when NO price is high (YES price is low)
  // We simulate entry at the MEDIAN price observed in the first 50% of the market's lifetime

  const getEntryPrices = db.prepare(`
    SELECT yes_price, scanned_at
    FROM market_snapshots
    WHERE cycle_id LIKE 'hist-%' AND market_id = ?
    ORDER BY scanned_at ASC
  `);

  const trades: SimulatedTrade[] = [];

  for (const s of settlements) {
    const prices = getEntryPrices.all(s.marketId) as any[];
    if (prices.length < 3) continue;

    // Use the first-half median price as simulated entry
    // This mimics "entering when the market is still forming"
    const halfIdx = Math.floor(prices.length * 0.5);
    const firstHalf = prices.slice(0, halfIdx);

    if (firstHalf.length === 0) continue;

    // Sort by yes_price to find median
    const sorted = [...firstHalf].sort((a, b) => a.yes_price - b.yes_price);
    const medianEntry = sorted[Math.floor(sorted.length / 2)];

    const entryYesPrice = medianEntry.yes_price;
    const entryNoPrice = 1 - entryYesPrice;

    // Skip if NO price is too low (would never enter)
    if (entryNoPrice < 0.50) continue;

    // Simulate PnL: BUY_NO at entryNoPrice
    // Win: gain (1 - entryNoPrice) per share
    // Lose: lose entryNoPrice per share
    const shares = POSITION_CAP / entryNoPrice;
    let pnl: number;

    if (s.yesWon) {
      // YES won → NO lost → we lose our cost
      pnl = -POSITION_CAP;
    } else {
      // NO won → we get $1/share, profit = shares * (1 - entryNoPrice)
      pnl = shares * (1 - entryNoPrice);
    }

    trades.push({
      marketId: s.marketId,
      city: s.city,
      targetDate: s.targetDate,
      bucketLabel: s.bucketLabel,
      bucketType: s.bucketType,
      unit: s.unit,
      entryNoPrice,
      entryYesPrice,
      entryTime: medianEntry.scanned_at,
      yesWon: s.yesWon,
      pnl,
      cost: POSITION_CAP,
    });
  }

  console.log(`  Simulated ${trades.length} BUY_NO trades`);
  return trades;
}

// ─── Step 3: Analysis Functions ──────────────────────────────────────────

interface BacktestResult {
  label: string;
  trades: number;
  wins: number;
  losses: number;
  wr: number;
  totalPnl: number;
  avgPnl: number;
}

function analyze(trades: SimulatedTrade[], label: string): BacktestResult {
  const wins = trades.filter(t => !t.yesWon).length;
  const losses = trades.filter(t => t.yesWon).length;
  const totalPnl = trades.reduce((sum, t) => sum + t.pnl, 0);

  return {
    label,
    trades: trades.length,
    wins,
    losses,
    wr: trades.length > 0 ? (wins / trades.length) * 100 : 0,
    totalPnl,
    avgPnl: trades.length > 0 ? totalPnl / trades.length : 0,
  };
}

function printResult(r: BacktestResult) {
  console.log(`  ${r.label}: ${r.trades} trades, ${r.wins}W/${r.losses}L, ` +
    `WR ${r.wr.toFixed(1)}%, PnL $${r.totalPnl.toFixed(2)}, avg $${r.avgPnl.toFixed(3)}`);
}

// ─── Step 4: Run All Backtests ───────────────────────────────────────────

function runBacktests(allTrades: SimulatedTrade[]) {

  // ── Backtest 1: minNoPrice thresholds ──
  console.log('\n' + '='.repeat(70));
  console.log('回测 1: NO 入场价下限 (minNoPrice)');
  console.log('='.repeat(70));

  const noPriceThresholds = [0.75, 0.78, 0.80, 0.82, 0.83, 0.84, 0.85, 0.87, 0.90];
  const noPriceResults: BacktestResult[] = [];

  for (const threshold of noPriceThresholds) {
    const filtered = allTrades.filter(t => t.entryNoPrice >= threshold);
    const result = analyze(filtered, `minNO >= $${threshold.toFixed(2)}`);
    noPriceResults.push(result);
    printResult(result);
  }

  // ── Backtest 2: City blacklist ──
  console.log('\n' + '='.repeat(70));
  console.log('回测 2: 城市黑名单');
  console.log('='.repeat(70));

  // No blacklist
  const noBlacklist = analyze(allTrades, '无黑名单');
  printResult(noBlacklist);

  // Current 7-city blacklist
  const current7 = allTrades.filter(t => !CURRENT_BLACKLIST.has(t.city));
  const result7 = analyze(current7, '当前 7 城市黑名单');
  printResult(result7);

  // Proposed 9-city blacklist
  const proposed9 = allTrades.filter(t => !PROPOSED_BLACKLIST.has(t.city));
  const result9 = analyze(proposed9, '+London+Singapore (9 城市)');
  printResult(result9);

  // ── City-level breakdown ──
  console.log('\n' + '='.repeat(70));
  console.log('回测 2b: 各城市详细数据');
  console.log('='.repeat(70));

  const cityMap = new Map<string, SimulatedTrade[]>();
  for (const t of allTrades) {
    if (!cityMap.has(t.city)) cityMap.set(t.city, []);
    cityMap.get(t.city)!.push(t);
  }

  const cityResults: BacktestResult[] = [];
  for (const [city, trades] of cityMap) {
    cityResults.push(analyze(trades, city));
  }
  cityResults.sort((a, b) => b.avgPnl - a.avgPnl);

  console.log(`  ${'城市'.padEnd(18)} ${'交易'.padStart(5)} ${'WR'.padStart(7)} ${'PnL'.padStart(10)} ${'avg/笔'.padStart(10)} ${'建议'.padStart(8)}`);
  console.log('  ' + '-'.repeat(62));
  for (const r of cityResults) {
    const suggestion = r.totalPnl < -3 ? '加黑名单' :
                       r.wr < 80 ? '观察' :
                       r.avgPnl < 0 ? '观察' : '保持';
    const inBlacklist = CURRENT_BLACKLIST.has(r.label) ? ' [已黑]' : '';
    console.log(`  ${(r.label + inBlacklist).padEnd(18)} ${String(r.trades).padStart(5)} ${(r.wr.toFixed(1) + '%').padStart(7)} $${r.totalPnl.toFixed(2).padStart(9)} $${r.avgPnl.toFixed(3).padStart(9)} ${suggestion.padStart(8)}`);
  }

  // ── Backtest 3: Bucket type ──
  console.log('\n' + '='.repeat(70));
  console.log('回测 3: 桶类型分析');
  console.log('='.repeat(70));

  const bucketTypes = ['single', 'range', 'lower_bound', 'upper_bound'];
  for (const bt of bucketTypes) {
    const filtered = allTrades.filter(t => t.bucketType === bt);
    if (filtered.length > 0) {
      printResult(analyze(filtered, `${bt}`));
    }
  }

  // Boundary = lower_bound + upper_bound (as in strategist report)
  const boundary = allTrades.filter(t => t.bucketType === 'lower_bound' || t.bucketType === 'upper_bound');
  if (boundary.length > 0) {
    printResult(analyze(boundary, 'boundary (lower+upper)'));
  }

  // ── Backtest 4: Combined optimization ──
  console.log('\n' + '='.repeat(70));
  console.log('回测 4: 组合优化');
  console.log('='.repeat(70));

  // A: Current params (7-city blacklist, minNO=0.80)
  const A = current7.filter(t => t.entryNoPrice >= 0.80);
  printResult(analyze(A, 'A. 当前参数 (7城市, minNO>=0.80)'));

  // B: +London+Singapore (9-city, minNO=0.80) - strategist recommended
  const B = proposed9.filter(t => t.entryNoPrice >= 0.80);
  printResult(analyze(B, 'B. +London+Singapore (9城市, minNO>=0.80)'));

  // C: 7-city + minNO=0.83
  const C = current7.filter(t => t.entryNoPrice >= 0.83);
  printResult(analyze(C, 'C. 7城市 + minNO>=0.83'));

  // D: 9-city + minNO=0.83
  const D = proposed9.filter(t => t.entryNoPrice >= 0.83);
  printResult(analyze(D, 'D. 9城市 + minNO>=0.83'));

  // E: 7-city + minNO=0.85
  const E = current7.filter(t => t.entryNoPrice >= 0.85);
  printResult(analyze(E, 'E. 7城市 + minNO>=0.85'));

  // ── Backtest 5: Time-based analysis ──
  console.log('\n' + '='.repeat(70));
  console.log('回测 5: 按日期分析趋势');
  console.log('='.repeat(70));

  const dateMap = new Map<string, SimulatedTrade[]>();
  for (const t of allTrades) {
    if (!dateMap.has(t.targetDate)) dateMap.set(t.targetDate, []);
    dateMap.get(t.targetDate)!.push(t);
  }

  const sortedDates = [...dateMap.keys()].sort();
  let cumPnl = 0;
  for (const date of sortedDates) {
    const trades = dateMap.get(date)!;
    const r = analyze(trades, date);
    cumPnl += r.totalPnl;
    console.log(`  ${date}: ${String(r.trades).padStart(4)} trades, ${r.wins}W/${r.losses}L, ` +
      `WR ${r.wr.toFixed(0).padStart(3)}%, PnL $${r.totalPnl.toFixed(2).padStart(8)}, cumPnL $${cumPnl.toFixed(2).padStart(8)}`);
  }

  // ── Backtest 6: Cross-validate with production data ──
  console.log('\n' + '='.repeat(70));
  console.log('回测 6: 与生产实盘数据交叉验证');
  console.log('='.repeat(70));

  try {
    const winData = JSON.parse(fs.readFileSync('/tmp/settled_win.json', 'utf8'));
    const lossData = JSON.parse(fs.readFileSync('/tmp/settled_loss.json', 'utf8'));

    const prodPositions = [...winData.data, ...lossData.data];
    console.log(`  生产实盘数据: ${prodPositions.length} 笔 (${winData.data.length}W + ${lossData.data.length}L)`);

    // Filter to $5 cap positions (same as strategist)
    const capped = prodPositions.filter((p: any) => p.totalCost <= 5.50);
    const cappedWins = capped.filter((p: any) => p.status === 'settled_win');
    const cappedLosses = capped.filter((p: any) => p.status === 'settled_loss');
    const cappedPnl = capped.reduce((s: number, p: any) => s + p.realizedPnl, 0);

    console.log(`  $5-cap 筛选后: ${capped.length} 笔 (${cappedWins.length}W + ${cappedLosses.length}L)`);
    console.log(`  实盘 WR: ${((cappedWins.length / capped.length) * 100).toFixed(1)}%`);
    console.log(`  实盘 PnL: $${cappedPnl.toFixed(2)}`);

    // Apply proposed blacklist B to production data
    const prodB = capped.filter((p: any) => !PROPOSED_BLACKLIST.has(p.city));
    const prodBWins = prodB.filter((p: any) => p.status === 'settled_win');
    const prodBLosses = prodB.filter((p: any) => p.status === 'settled_loss');
    const prodBPnl = prodB.reduce((s: number, p: any) => s + p.realizedPnl, 0);

    console.log(`\n  方案 B (+London+Singapore) 应用于实盘:`);
    console.log(`  交易: ${prodB.length} (${prodBWins.length}W + ${prodBLosses.length}L)`);
    console.log(`  WR: ${((prodBWins.length / prodB.length) * 100).toFixed(1)}%`);
    console.log(`  PnL: $${prodBPnl.toFixed(2)}`);

    // City breakdown from production
    console.log(`\n  生产实盘各城市 ($5-cap, BUY_NO):`);
    const prodCityMap = new Map<string, {wins: number, losses: number, pnl: number}>();
    for (const p of capped) {
      if (p.side !== 'BUY_NO') continue;
      const city = p.city;
      if (!prodCityMap.has(city)) prodCityMap.set(city, {wins: 0, losses: 0, pnl: 0});
      const c = prodCityMap.get(city)!;
      if (p.status === 'settled_win') c.wins++;
      else c.losses++;
      c.pnl += p.realizedPnl;
    }

    const prodCities = [...prodCityMap.entries()].sort((a, b) => b[1].pnl - a[1].pnl);
    console.log(`  ${'城市'.padEnd(18)} ${'交易'.padStart(5)} ${'WR'.padStart(7)} ${'PnL'.padStart(10)}`);
    console.log('  ' + '-'.repeat(42));
    for (const [city, data] of prodCities) {
      const total = data.wins + data.losses;
      const wr = ((data.wins / total) * 100).toFixed(1);
      const bl = CURRENT_BLACKLIST.has(city) ? ' [黑]' : PROPOSED_BLACKLIST.has(city) ? ' [+黑]' : '';
      console.log(`  ${(city + bl).padEnd(18)} ${String(total).padStart(5)} ${(wr + '%').padStart(7)} $${data.pnl.toFixed(2).padStart(9)}`);
    }

  } catch (e) {
    console.log('  [跳过] 无法读取生产实盘数据文件');
  }

  // ── Summary ──
  console.log('\n' + '='.repeat(70));
  console.log('总结: 独立回测 vs 策略师回测对比');
  console.log('='.repeat(70));

  console.log('\n  策略师报告 (141 笔实盘 $5-cap):');
  console.log('  方案 A (当前): 113 trades, 92.0% WR, PnL $36.70');
  console.log('  方案 B (+LDN+SGP): 97 trades, 94.8% WR, PnL $47.81');

  const myA = analyze(A.filter(t => t.entryNoPrice >= 0.80), '');
  const myB = analyze(B.filter(t => t.entryNoPrice >= 0.80), '');
  console.log(`\n  独立回测 (${allTrades.length} 笔模拟, 市场价格快照):`);
  console.log(`  方案 A (当前): ${myA.trades} trades, ${myA.wr.toFixed(1)}% WR, PnL $${myA.totalPnl.toFixed(2)}`);
  console.log(`  方案 B (+LDN+SGP): ${myB.trades} trades, ${myB.wr.toFixed(1)}% WR, PnL $${myB.totalPnl.toFixed(2)}`);
}

// ─── Main ────────────────────────────────────────────────────────────────

function main() {
  console.log('='.repeat(70));
  console.log('独立回测验证 -- 基于 531 万条市场价格快照');
  console.log('数据源: market_snapshots (hist-* cycle IDs)');
  console.log('目的: 独立验证策略师的参数优化回测结论');
  console.log('='.repeat(70));

  const settlements = identifySettledMarkets();
  const trades = simulateTrades(settlements);

  // Filter to BUY_NO only (matching strategist's scope)
  const buyNoTrades = trades.filter(t => t.entryNoPrice >= 0.50);
  console.log(`  BUY_NO trades (NO >= $0.50): ${buyNoTrades.length}`);

  runBacktests(buyNoTrades);

  db.close();
}

main();
