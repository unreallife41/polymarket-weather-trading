#!/usr/bin/env tsx
// ============================================================
// Backtest: Re-settle all historical positions with actual temperatures
// Uses Open-Meteo API to fetch real observed temps and compare
// against simulation settlement results
// ============================================================

import https from 'https';

const SERVER = process.env.SERVER_URL || 'http://185.70.184.98:8217';
const AUTH = process.env.AUTH_HEADER || 'Basic YWRtaW46V2VhdGhlcjIwMjQh';

// City coordinates (must match cities.ts)
const CITY_COORDS: Record<string, { lat: number; lon: number; unit: 'F' | 'C' }> = {
  'New York':      { lat: 40.7769, lon: -73.8740, unit: 'F' },
  'San Francisco': { lat: 37.6213, lon: -122.3790, unit: 'F' },
  'Los Angeles':   { lat: 33.9425, lon: -118.4081, unit: 'F' },
  'Chicago':       { lat: 41.9742, lon: -87.9073, unit: 'F' },
  'Houston':       { lat: 29.9844, lon: -95.3414, unit: 'F' },
  'Dallas':        { lat: 32.8998, lon: -97.0403, unit: 'F' },
  'Austin':        { lat: 30.1945, lon: -97.6699, unit: 'F' },
  'Denver':        { lat: 39.8561, lon: -104.6737, unit: 'F' },
  'Atlanta':       { lat: 33.6407, lon: -84.4277, unit: 'F' },
  'Miami':         { lat: 25.7959, lon: -80.2870, unit: 'F' },
  'Seattle':       { lat: 47.4502, lon: -122.3088, unit: 'F' },
  'Seoul':         { lat: 37.4602, lon: 126.4407, unit: 'C' },
  'Shanghai':      { lat: 31.1434, lon: 121.8052, unit: 'C' },
  'Singapore':     { lat: 1.3502, lon: 103.9944, unit: 'C' },
  'Tokyo':         { lat: 35.5533, lon: 139.7811, unit: 'C' },
  'Hong Kong':     { lat: 22.3080, lon: 113.9185, unit: 'C' },
  'Taipei':        { lat: 25.0777, lon: 121.2325, unit: 'C' },
  'Beijing':       { lat: 40.0799, lon: 116.6031, unit: 'C' },
  'Chongqing':     { lat: 29.7192, lon: 106.6413, unit: 'C' },
  'Shenzhen':      { lat: 22.6393, lon: 113.8107, unit: 'C' },
  'Wuhan':         { lat: 30.7838, lon: 114.2081, unit: 'C' },
  'Chengdu':       { lat: 30.5728, lon: 103.9422, unit: 'C' },
  'Lucknow':       { lat: 26.7606, lon: 80.8893, unit: 'C' },
  'London':        { lat: 51.5053, lon: 0.0553, unit: 'C' },
  'Munich':        { lat: 48.3537, lon: 11.7750, unit: 'C' },
  'Paris':         { lat: 49.0097, lon: 2.5479, unit: 'C' },
  'Tel Aviv':      { lat: 32.0114, lon: 34.8867, unit: 'C' },
  'Warsaw':        { lat: 52.1657, lon: 20.9671, unit: 'C' },
  'Madrid':        { lat: 40.4936, lon: -3.5668, unit: 'C' },
  'Milan':         { lat: 45.6306, lon: 8.7281, unit: 'C' },
  'Ankara':        { lat: 40.1281, lon: 32.9951, unit: 'C' },
  'Toronto':       { lat: 43.6772, lon: -79.6306, unit: 'C' },
  'Sao Paulo':     { lat: -23.6261, lon: -46.6564, unit: 'C' },
  'Buenos Aires':  { lat: -34.8222, lon: -58.5358, unit: 'C' },
  'Wellington':    { lat: -41.3272, lon: 174.8050, unit: 'C' },
};

function httpsGet(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const proto = url.startsWith('https') ? https : require('http');
    proto.get(url, (res: any) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
        catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

function httpGetWithAuth(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const proto = require('http');
    const parsed = new URL(url);
    const opts = {
      hostname: parsed.hostname,
      port: parsed.port,
      path: parsed.pathname + parsed.search,
      headers: { 'Authorization': AUTH },
    };
    proto.get(opts, (res: any) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
        catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

// Actual temp cache to avoid redundant API calls
const actualTempCache = new Map<string, number | null>();

async function getActualTemp(city: string, targetDate: string): Promise<number | null> {
  const key = `${city}:${targetDate}`;
  if (actualTempCache.has(key)) return actualTempCache.get(key)!;

  const coords = CITY_COORDS[city];
  if (!coords) {
    console.log(`  [SKIP] City not found: ${city}`);
    actualTempCache.set(key, null);
    return null;
  }

  const targetMs = new Date(targetDate + 'T12:00:00Z').getTime();
  const daysAgo = Math.ceil((Date.now() - targetMs) / 86400000);
  const pastDays = Math.max(1, daysAgo + 1);
  const tempUnit = coords.unit === 'F' ? 'fahrenheit' : 'celsius';
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lon}&daily=temperature_2m_max&past_days=${pastDays}&forecast_days=0&temperature_unit=${tempUnit}&timezone=UTC`;

  try {
    const data = await httpsGet(url);
    const idx = data.daily?.time?.indexOf(targetDate);
    if (idx === -1 || idx === undefined) {
      console.log(`  [MISS] ${city} ${targetDate} not in response (dates: ${data.daily?.time?.join(',')})`);
      actualTempCache.set(key, null);
      return null;
    }
    const raw = data.daily.temperature_2m_max[idx];
    if (raw === null) {
      actualTempCache.set(key, null);
      return null;
    }
    const temp = Math.round(raw);
    actualTempCache.set(key, temp);
    return temp;
  } catch (e) {
    console.log(`  [ERROR] ${city} ${targetDate}: ${(e as Error).message}`);
    actualTempCache.set(key, null);
    return null;
  }
}

function isActualInBucket(actualTemp: number, bucketLabel: string | null | undefined, targetTemp: number): boolean {
  if (!bucketLabel) return actualTemp === targetTemp;
  const label = bucketLabel.toLowerCase();
  if (label.includes('or below')) return actualTemp <= targetTemp;
  if (label.includes('or higher')) return actualTemp >= targetTemp;
  const rangeMatch = bucketLabel.match(/(-?\d+)-(-?\d+)/);
  if (rangeMatch) {
    const low = parseInt(rangeMatch[1], 10);
    const high = parseInt(rangeMatch[2], 10);
    return actualTemp >= low && actualTemp <= high;
  }
  return actualTemp === targetTemp;
}

async function main() {
  console.log('='.repeat(60));
  console.log('  Backtest: Re-settle with Actual Temperatures');
  console.log('='.repeat(60));

  // Fetch all settled positions from the API
  const winData = await httpGetWithAuth(`${SERVER}/api/positions?status=settled_win&limit=500`);
  const lossData = await httpGetWithAuth(`${SERVER}/api/positions?status=settled_loss&limit=500`);

  const allSettled = [...(winData.data || []), ...(lossData.data || [])];
  console.log(`\nTotal settled positions: ${allSettled.length}`);
  console.log(`  Wins: ${winData.data?.length || 0}, Losses: ${lossData.data?.length || 0}`);

  let simWins = 0, simLosses = 0;
  let actualWins = 0, actualLosses = 0, actualSkipped = 0;
  let simPnl = 0, actualPnl = 0;

  const results: {
    city: string; targetDate: string; bucket: string; side: string;
    simTemp: number; actualTemp: number | null;
    simResult: string; actualResult: string;
    simPnl: number; actualPnl: number;
    cost: number; shares: number;
    match: boolean;
  }[] = [];

  // Rate limit Open-Meteo: 1 request per 100ms
  const uniqueCityDates = new Set(allSettled.map((p: any) => `${p.city}:${p.targetDate}`));
  console.log(`\nFetching actual temperatures for ${uniqueCityDates.size} city-date combinations...`);

  for (const key of uniqueCityDates) {
    const [city, date] = key.split(':');
    await getActualTemp(city, date);
    await new Promise(r => setTimeout(r, 100)); // Rate limit
  }

  console.log(`\nRe-settling ${allSettled.length} positions...\n`);

  for (const pos of allSettled) {
    const simTemp = pos.settlementTemp;
    const actualTemp = actualTempCache.get(`${pos.city}:${pos.targetDate}`) ?? null;
    const cost = pos.totalCost;
    const shares = pos.shares;

    // Original simulation result
    const simYes = isActualInBucket(simTemp, pos.bucketLabel, pos.targetTemp);
    const simWin = pos.side === 'BUY_NO' ? !simYes : simYes;
    const simPositionPnl = simWin ? shares - cost : -cost;
    simPnl += simPositionPnl;
    if (simWin) simWins++; else simLosses++;

    // Actual temperature result
    let actualResult = 'N/A';
    let actualPositionPnl = 0;
    if (actualTemp !== null) {
      const actualYes = isActualInBucket(actualTemp, pos.bucketLabel, pos.targetTemp);
      const actualWin_ = pos.side === 'BUY_NO' ? !actualYes : actualYes;
      actualPositionPnl = actualWin_ ? shares - cost : -cost;
      actualPnl += actualPositionPnl;
      if (actualWin_) { actualWins++; actualResult = 'WIN'; }
      else { actualLosses++; actualResult = 'LOSS'; }
    } else {
      actualSkipped++;
      actualResult = 'SKIP';
    }

    const match = actualResult === (simWin ? 'WIN' : 'LOSS');

    results.push({
      city: pos.city, targetDate: pos.targetDate,
      bucket: pos.bucketLabel, side: pos.side,
      simTemp, actualTemp,
      simResult: simWin ? 'WIN' : 'LOSS',
      actualResult,
      simPnl: simPositionPnl, actualPnl: actualPositionPnl,
      cost, shares, match,
    });
  }

  // Print results
  console.log('-'.repeat(120));
  console.log(
    'City'.padEnd(16) +
    'Date'.padEnd(12) +
    'Bucket'.padEnd(18) +
    'SimT'.padEnd(6) +
    'ActT'.padEnd(6) +
    'SimRes'.padEnd(8) +
    'ActRes'.padEnd(8) +
    'SimPnl'.padEnd(10) +
    'ActPnl'.padEnd(10) +
    'Match'
  );
  console.log('-'.repeat(120));

  for (const r of results.sort((a, b) => a.targetDate.localeCompare(b.targetDate) || a.city.localeCompare(b.city))) {
    const line =
      (r.city || '?').padEnd(16) +
      (r.targetDate || '?').padEnd(12) +
      (r.bucket || '?').padEnd(18) +
      String(r.simTemp ?? '?').padEnd(6) +
      (r.actualTemp !== null ? String(r.actualTemp) : '?').padEnd(6) +
      (r.simResult || '?').padEnd(8) +
      (r.actualResult || '?').padEnd(8) +
      (r.simPnl >= 0 ? '+' : '') + r.simPnl.toFixed(2).padEnd(9) +
      (r.actualPnl >= 0 ? '+' : '') + r.actualPnl.toFixed(2).padEnd(9) +
      (r.match ? 'YES' : r.actualResult === 'SKIP' ? '-' : '**NO**');
    console.log(line);
  }

  // Summary
  const actualSettled = actualWins + actualLosses;
  console.log('\n' + '='.repeat(60));
  console.log('BACKTEST SUMMARY');
  console.log('='.repeat(60));
  console.log(`\nSimulation Results:`);
  console.log(`  Settled: ${simWins + simLosses} | Wins: ${simWins} | Losses: ${simLosses}`);
  console.log(`  Win Rate: ${((simWins / (simWins + simLosses)) * 100).toFixed(1)}%`);
  console.log(`  Total PnL: $${simPnl.toFixed(2)}`);
  console.log(`\nActual Temperature Results:`);
  console.log(`  Settled: ${actualSettled} | Wins: ${actualWins} | Losses: ${actualLosses} | Skipped: ${actualSkipped}`);
  if (actualSettled > 0) {
    console.log(`  Win Rate: ${((actualWins / actualSettled) * 100).toFixed(1)}%`);
    console.log(`  Total PnL: $${actualPnl.toFixed(2)}`);
  }

  const mismatches = results.filter(r => !r.match && r.actualResult !== 'SKIP');
  if (mismatches.length > 0) {
    console.log(`\nMISMATCHES (simulation vs actual): ${mismatches.length}`);
    for (const m of mismatches) {
      console.log(`  ${m.city} ${m.targetDate} ${m.bucket}: sim=${m.simResult}(${m.simTemp}) actual=${m.actualResult}(${m.actualTemp}) pnl_diff=$${(m.actualPnl - m.simPnl).toFixed(2)}`);
    }
  }

  console.log('\n' + '='.repeat(60));
}

main().catch(e => {
  console.error('Backtest failed:', e.message);
  process.exit(1);
});
