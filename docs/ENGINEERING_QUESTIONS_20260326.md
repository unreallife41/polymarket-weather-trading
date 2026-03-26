# Engineering Analysis & Questions for Strategy Designer

**Date:** 2026-03-26 (Updated)
**Author:** Engineering (Capy)
**Context:** Day 5 analysis cross-validated with SYSTEM_ANALYSIS_20260326.md
**Update:** Added Polymarket real settlement integration (replaces simulation)

---

## Part 1: Cross-Validation Summary

### Analyst Report Accuracy

The Day 5 analyst report (SYSTEM_ANALYSIS_20260326.md) infrastructure and PnL data is accurate. However, there are **4 factual corrections** needed:

| Analyst Claim | Engineering Evidence | Correction |
|---|---|---|
| "Zero open-meteo or actual references in any Day 5 log" | **63 `[actual-temp]` log entries** found in weather-2026-03-26-20.log | Open-Meteo API IS being called. It's failing for a specific reason (see Part 2). |
| "Zero per-position settlement logs" | **49 detailed `[settlement][settled]` entries** in trading-2026-03-26-20.log with city, bucket, temp, PnL | Settlement logging is fully functional since Sprint 1.5. |
| "$5 min position size UNCLEAR" | **50+ `[execute][reject]` entries per hour**, kellySize=$4.92 rejected against minPositionSize=$5 | $5 floor is working and actively rejecting sub-$5 signals. |
| "Trade rejection logging NOT IMPLEMENTED" | Rejection entries include reason: `Position below minimum size floor` | Rejection logging with reason codes is implemented. |

**Root cause of discrepancy:** The analyst likely used the old 200-line log API limit, or searched using incorrect keywords. Sprint 1.5 expanded the log API to 500 lines (max 5000) and added keyword search. The settlement logs occur at 20:02 UTC+8 and are visible in the 20.log file with the `[settlement]` keyword.

### Sprint 1.5 Actual Status

| Item | Analyst Assessment | Engineering Assessment | Evidence |
|---|---|---|---|
| [P0] Open-Meteo actual temp | NOT FIXED | **Root cause found, fix deployed** | `forecast_days=0` excluded today's date (see Part 2) |
| [P1] Settlement logging | PARTIAL | **FULLY WORKING** | 49 per-position entries with full details |
| [P1] $5 min position size | UNCLEAR | **WORKING** | 50+/hour rejection logs at $4.92 |
| [P2] Trade rejection logging | NOT IMPLEMENTED | **WORKING** | Reason codes in reject entries |

---

## Part 2: P0 Root Cause & Fix

### The Bug

`ActualTemperatureService.ts` line 126 used `forecast_days=0` in the Open-Meteo API URL. This parameter tells Open-Meteo to exclude today's date from the response.

**Timeline:**
- Positions settle at noon UTC on the targetDate (same day)
- At 12:02 UTC on 03-26, `daysAgo = Math.ceil(2min / 24h) = 1`
- `pastDays = daysAgo + 1 = 2`
- `past_days=2, forecast_days=0` returns dates [03-24, 03-25] -- missing 03-26
- Target date not found in response -> fallback to simulation

### The Fix

Changed `forecast_days=0` to `forecast_days=1` when `daysAgo <= 1` (settlement within last 24h). This includes today's date in the response. Verified: Open-Meteo with `forecast_days=1` returns today's temperature (partial observation at noon UTC).

Also relaxed the same-day guard from `utcHour < 18` to `utcHour < 10`, since settlement happens at noon UTC and Asian/European cities already have their daily max by then.

### Verification needed after deployment

The fix will be validated at tomorrow's 74-position settlement (~12:00 UTC on 03-27). Expected log pattern:
```
[actual-temp][calc] Date calculation {daysAgo: 1, ...}
[actual-temp][fetch] Requesting Open-Meteo {..., forecast_days: 1}
[actual-temp][success] Fetched actual temperature {temp: XX, source: "open-meteo"}
[settlement][settled] ... {settlementSource: "open-meteo"}
```

---

## Part 3: Simulation Settlement Clarification

The current `source=simulation` settlement mechanism uses **our own forecast + Gaussian random noise**, NOT Polymarket's actual settlement data:

```
settlementTemp = Math.round(forecastMax + normalRandom() * forecastSigma)
```

This means:
- **96.7% win rate is based on random noise around our own prediction**, not real-world outcomes
- The wins/losses are essentially a dice roll weighted by our forecast's sigma
- This does NOT reflect whether our predictions would profit on Polymarket's actual settlements
- Previous backtest with actual Open-Meteo temps showed 90.5% win rate but **-$48.34 PnL** (wins are small, losses are large)

---

## Part 4: Questions for Strategy Designer

### Q1: Polymarket Settlement Timing Confirmation (CRITICAL)

Our system uses `expires_at = targetDate + 'T12:00:00Z'` (same day noon UTC). This means:

- targetDate=2026-03-27 positions settle at 2026-03-27 12:00 UTC
- At that time: Tokyo 21:00 (day over), London 12:00 (midday), New York 07:00 (morning)

**Question:** Does Polymarket actually settle temperature markets at noon UTC on the targetDate itself, or at noon UTC on targetDate+1 day? If it's targetDate+1 day, our expires_at calculation is wrong and we're settling 24 hours too early.

**Impact:** If wrong, all 151 historical settlements have incorrect timing. The fix is simple (`targetDate + 1 day + T12:00:00Z`), but changes the entire Open-Meteo data availability picture -- with +1 day, all cities would have finalized actual temperatures.

### Q2: Same-Day Temperature Accuracy for US Cities

If Polymarket does settle on the same day at noon UTC, then for US cities:
- New York at 07:00 local: daily max hasn't occurred yet
- Chicago at 06:00 local: daily max hasn't occurred yet
- Los Angeles at 04:00 local: daily max hasn't occurred yet

**Question:** How does Polymarket determine the "highest temperature" for US cities when the market closes before their daily max? Does it use the max up to that point, a forecast, or defer to end-of-day data?

**Impact:** If Polymarket uses end-of-day data (collected after market close), our same-day Open-Meteo data at noon UTC will differ from the settlement value for US cities. This could cause systematic losses on US city positions.

### Q3: Backtest Results Assessment

The previous backtest (74 positions re-settled with actual Open-Meteo data) showed:
- Win rate: 90.5% (good)
- But net PnL: -$48.34 (bad)
- Main losses: Dallas 84F+ buckets (-$51), Hong Kong 26C (-$25.69) -- all legacy large positions

**Question:** Given the negative PnL despite 90.5% win rate, should we:
(a) Reduce maximum position size cap further (current legacy positions up to $25)
(b) Add a loss-per-position cap (e.g., max $15 cost per position)
(c) Accept that legacy positions will clear naturally and focus on new $5-$18 positions
(d) Recalibrate sigma/confidence thresholds to avoid extreme bucket bets

### Q4: Date Concentration Risk

Tomorrow's settlement: **74 positions (77% of portfolio)** all settling at once.

**Question:** Should we implement a date diversification rule? For example:
- Max 40% of positions on any single target date
- Force spread across 3+ target dates

This would reduce single-day settlement risk but may reduce capital efficiency.

### Q5: Strategy Alignment Metrics Update

Current Day 5 metrics:
- W1:W2 ratio: 65%:35% (target >70% W1)
- Win rate: 96.7% (simulation, meaningless)
- Position count: 96/100
- Capital deployed: 95.0%

**Question:** After the Open-Meteo fix is verified working (expected Day 6), what is the minimum observation period and metrics threshold before approving Phase 2?

Proposed criteria:
- 48 hours of `source=open-meteo` settlements
- Real win rate > 55%
- Real PnL positive
- No position size > $20
- W1 ratio > 60%

Do you agree with these thresholds, or should they be adjusted?

---

## Part 5: Today's Settlement Details (for reference)

**49 positions settled @ 12:02 UTC (20:02 UTC+8), all source=simulation:**

| Result | Count | Total PnL |
|---|---|---|
| Win | 46 | +$118.59 (est.) |
| Loss | 3 | -$39.35 |
| **Net** | **49** | **+$79.24** |

**3 losses:**
| City | Bucket | SimTemp | Forecast | Error | PnL |
|---|---|---|---|---|---|
| Paris | 5C | 5 | 9.3 | -4.3 | -$25.65 |
| Chicago | 66-67F | 66 | 77.8 | -11.8 | -$9.83 |
| Wuhan | 20C | 20 | 14.8 | +5.2 | -$3.87 |

Paris -$25.65 is a legacy large position ($25.65 cost). Chicago and Wuhan are also notable -- simulated temps happened to land in the exact bet bucket.

---

---

## Part 6: Polymarket Real Settlement Integration (NEW)

### Problem

The simulation settlement uses `forecastMax + Gaussian noise` — our OWN data with random noise. This produces meaningless win rates (96.7%) that do not reflect real market outcomes.

### Solution Implemented

New settlement priority chain:

```
1. Polymarket Resolution (BEST) — Query Gamma API for actual market outcome
   → outcomePrices=["0","1"] = NO wins, ["1","0"] = YES wins
   → 100% accurate, matches real trading P&L

2. Open-Meteo Actual Temp (GOOD) — Real weather observation
   → Used for calibration even when Polymarket resolves
   → Also used as fallback if Gamma API fails

3. Simulation Noise (LAST RESORT) — Only after 24h timeout
   → forecastMax + normalRandom() * sigma
   → Should rarely be needed now
```

### Key Discovery: Polymarket Settlement Timing

From Chicago 03-25 data:
- `endDate: 2026-03-25T12:00:00Z` (market STOPS TRADING at noon UTC)
- `closedTime: 17:37 ~ 22:33 UTC` (oracle resolves 5-10h LATER)
- `automaticallyResolved: true`

This means our system will now:
1. At noon UTC: positions expire, start checking for Polymarket resolution
2. Polymarket hasn't resolved yet → system WAITS (logs `[settlement][wait]`)
3. Every 5 minutes, re-checks
4. ~5-10h later: Polymarket resolves → system settles with `source=polymarket`
5. After 24h timeout: falls back to Open-Meteo / simulation

### Impact

- Win rate will now reflect REAL Polymarket outcomes
- PnL will be 100% accurate for real trading validation
- No more "simulation" settlements unless Gamma API is completely unreachable
- Answers Q1 partially: `endDate` IS the targetDate at noon UTC, but resolution happens later

### Verification

Expected log pattern after deployment:
```
[settlement][start] Checking for expired positions
[settlement][batch] Found expired positions to settle {count: 74}
[settlement][wait] Waiting for Polymarket resolution {hoursSinceExpiry: "0.1", maxWaitHours: 24}
... (positions remain pending for ~5-10h) ...
[gamma][resolution] Market resolved {yesWins: false, closedTime: "2026-03-27T17:30:00Z"}
[settlement][polymarket] Using Polymarket resolution {yesOutcome: false, isWin: true, source: "polymarket"}
[settlement][settled] Position settled {settlementSource: "polymarket", result: "settled_win"}
```

---

*Report generated: 2026-03-26 (updated with Polymarket settlement integration)*
*Next settlement: 2026-03-27 ~17:00-22:00 UTC (74 positions, awaiting Polymarket resolution)*
*Settlement sources: Polymarket resolution (primary) > Open-Meteo (fallback) > Simulation (last resort)*
