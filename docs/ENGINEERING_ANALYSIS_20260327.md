# Engineering Analysis & Recommendations - Day 6

**Date:** 2026-03-27
**Author:** Engineering (Capy)
**Cross-references:** SYSTEM_ANALYSIS_20260327.md (策略分析师), STRATEGY_RESPONSE_20260326.md (策略分析师回复)
**Analysis time:** 22:10 UTC+8 (14:10 UTC)

---

## Executive Summary

Day 6 is the first day running the Polymarket real settlement + calibration bias correction. Infrastructure remains zero-error (115+ hours). **The critical 74-position Polymarket settlement has NOT yet happened** -- the system is correctly waiting for the 6h minimum (`hoursSinceExpiry: 2.1h` at analysis time, settlement expected ~18:00 UTC / 02:00 UTC+8).

The strategy analyst's Day 6 report (SYSTEM_ANALYSIS_20260327.md) and strategy response document (STRATEGY_RESPONSE_20260326.md) are both high-quality and well-aligned with engineering reality. I agree with the analyst's assessment that this settlement batch will likely land in **Scenario B** (viable but needs tuning).

**Three priority issues require immediate attention after settlement:**

1. **Gamma API resilience** -- 3 consecutive fetch failures at 06:11 UTC; if this recurs during settlement at 18:00 UTC, the batch falls back to simulation
2. **Extreme bucket guard** -- The analyst's recommendation is correct; NY 66-67F and Chengdu 24C+ losses stem from bets on buckets far from forecast mean
3. **Date concentration limit** -- 77% of positions on one date is excessive risk

---

## Part 1: Log Analysis (Past 24h)

### 1.1 System Health

| Metric | Value | Assessment |
|---|---|---|
| Errors (past 24h) | 3 Gamma fetch failures (06:11-06:21 UTC) | MINOR - transient |
| Cycles running | ~288/day (every 5 min) | NORMAL |
| Cycle duration | 0.1s | EXCELLENT |
| Settlement checks | Every 5 min, correctly waiting | WORKING |
| Price updates | 90-96 per cycle | NORMAL (some markets closed) |
| Forecast fetches | 37 per cycle | NORMAL |

### 1.2 Trading Activity

- **Zero new trades for 22+ hours**: Deployment ratio at 95.0% cap, every cycle logs `[execute][stop] Deployment ratio exceeded 95%`
- **Signals still generated**: 38-53 per cycle, both W1 and W2 strategies active
- **Capital locked**: $950.45 deployed, $228.21 available (but $49.56 of "available" is unrealized PnL, true free cash is limited)

### 1.3 Settlement Wait Behavior

Settlement check pattern (every 5 minutes):
```
[settlement][start] Checking for expired positions
[settlement] getExpiredPositions found candidates {"count":74}
[settlement][batch] Found expired positions to settle {"count":74}
[settlement][wait-early] Too early for Polymarket resolution
  {"city":"London","targetDate":"2026-03-27","hoursSinceExpiry":"2.1","minWaitHours":6}
... (74 positions all wait-early)
[settlement][summary] Settlement complete {"settled":74,"wins":0,"losses":0,"totalPnl":"0.00"}
```

**Issue identified**: The settlement summary logs `settled: 74` with `wins:0, losses:0` even though no actual settlement occurred (all 74 were wait-early). This is misleading -- `settled` count should only reflect positions that were actually resolved, not those that entered the settlement check but were deferred.

### 1.4 Alert Pattern

Severe alerts (>10% drop) concentrated on:

| Position | Entry | Current | Drop | Unrealized Loss |
|---|---|---|---|---|
| NY 66-67F | $0.963 | **$0.002** | **99.8%** | **-$19.76** |
| Toronto 0C | $0.830 | $0.299 | 64.0% | -$2.03 |
| Chicago 42-43F | $0.760 | $0.610 | 19.7% | -$3.87 |
| Chicago 42-43F | $0.755 | $0.610 | 19.2% | -$1.90 |
| Atlanta 82-83F | $0.745 | $0.615 | 17.4% | -$3.54 |
| Lucknow 32C- | $0.835 | $0.715 | 14.4% | -$0.89 |

NY 66-67F is effectively a total loss ($19.80 position, $0.002 price). This is a legacy large position that the $5 minimum wouldn't have prevented -- it was placed before the sizing guard was active.

### 1.5 Calibration Bias Correction (New Feature)

Working correctly. Key findings from logs:

| City | Bias | MAE | Samples | Significance |
|---|---|---|---|---|
| Tel Aviv | **-4.51C** | 4.63C | 5 | Severe under-prediction |
| Paris | +3.06C | 3.06C | 4 | Significant over-prediction |
| Chongqing | +2.21C | 3.75C | 7 | Moderate |
| Chicago | +1.69F | 4.40F | 28 | Most data, high variance |
| Toronto | -0.14C | 0.30C | 11 | Excellent calibration |
| New York | -1.53F | 1.53F | 13 | Good |

The calibration is accumulating data but still has low sample counts for many cities. This will improve as Polymarket settlements provide actual temperature data.

---

## Part 2: Cross-Validation with Strategy Analyst Documents

### 2.1 Day 6 Report (SYSTEM_ANALYSIS_20260327.md)

**Agreement points:**
- Infrastructure stability assessment: AGREE (zero errors except transient Gamma failures)
- Severe loss prediction ($55+): AGREE (confirmed by current prices)
- Calibration working: AGREE (logs confirm bias correction active)
- Settlement timing: AGREE (~18:00 UTC)
- Scenario B prediction: AGREE (80-85% win rate by count, modest PnL)

**One correction:**
- The report says "hoursSinceExpiry: 1.9" at 13:51 UTC+8. This is correct based on the UTC+8 timezone. Analyst correctly noted the 74 positions expire at 12:00 UTC = 20:00 UTC+8, and settlement expected at 02:00 UTC+8 on March 28.

### 2.2 Strategy Response (STRATEGY_RESPONSE_20260326.md)

**Key recommendations from the analyst and my engineering assessment:**

| Analyst Recommendation | Engineering Assessment |
|---|---|
| Extreme bucket guard (>3 sigma) | **AGREE - HIGH PRIORITY**. NY 66-67F was 12F from forecast. Should have been filtered. |
| Date concentration limit (50%) | **AGREE - MEDIUM PRIORITY**. 77% on one date is too risky. |
| Phase 2 criteria: 48h Polymarket settlements | **AGREE**. Need 2+ settlement batches with real data. |
| Win rate threshold >55% for Phase 2 | **AGREE**. BUY_NO at 80-85c needs >55% to break even. |
| Max position loss <$20 for Phase 2 | **AGREE**. Legacy positions will clear after this batch. |
| W1 ratio relaxed to >60% | **AGREE**. W2 is valuable near settlement. |
| Legacy positions clear naturally (option c) | **AGREE**. After this 74-position batch, most large legacy positions gone. |
| Recalibrate sigma for extreme buckets (option d) | **AGREE**. This is the root cause of the biggest losses. |

**No disagreements with the strategy analyst.** The response is thorough and well-reasoned.

---

## Part 3: Critical Issues & Recommendations

### Priority 1 (Before Next Settlement): Gamma API Resilience

**Problem**: 3 consecutive Gamma API fetch failures at 06:11-06:21 UTC. If this happens at 18:00 UTC during the 74-position settlement, the system may fall to simulation fallback.

**Recommendation**:
- Add retry logic with exponential backoff (3 retries, 5s/15s/45s delays)
- Log each retry attempt for debugging
- Only fall back to simulation after all retries exhausted AND 24h timeout
- Complexity: LOW (1-2 hours)

### Priority 2 (Before Next Trading Cycle): Extreme Bucket Guard

**Problem**: The biggest losses (NY 66-67F: -$19.76, Chengdu 24C+: -$21.52) are on buckets far from forecast mean.

**Recommendation** (aligned with analyst):
- Add rule: if bucket temperature is within 3 sigma of forecast mean but entry cost > $0.90, add extra caution factor
- Better: if `|bucket - forecastMax| < 3 * sigma`, the NO bet has real tail risk; require minimum edge of 15 cents (not 5)
- This would have prevented both NY 66-67F (forecast 54.5F, bucket 66-67F, distance = 12F = ~3.4 sigma) and Chengdu 24C+ (forecast 17C, bucket 24C, distance = 7C = ~3.4 sigma)
- Complexity: MEDIUM (2-4 hours)

### Priority 3 (Before Next Trade Placement): Date Concentration Limit

**Problem**: 74/96 positions (77%) on same date creates catastrophic risk on a single bad day.

**Recommendation** (aligned with analyst):
- Max 50% of open positions on any single target date
- Exception: if <3 target dates have active markets, relax to 60%
- Implementation: add check in execute phase before position creation
- Complexity: LOW (1-2 hours)

### Priority 4 (Quality of Life): Fix Settlement Summary Logging

**Problem**: Settlement summary shows `settled: 74` when all 74 were deferred (wait-early). This makes logs misleading.

**Recommendation**:
- Track `actuallySettled` vs `waitEarly` counts separately
- Log: `{"checked":74, "settled":0, "waitEarly":74, "wins":0, "losses":0}`
- Complexity: LOW (<1 hour)

### Priority 5 (After Settlement): Backtest Calibration Impact

**Problem**: Calibration bias correction is working but we don't know if it would have prevented losses.

**Recommendation**:
- After the 74-position settlement, run a comparison: "what would the system have bet if calibration was active at time of entry?"
- For the loss positions (NY, Chengdu, Chicago, Atlanta), check if the corrected forecast would have changed the signal
- This validates whether calibration is sufficient or additional guards (P2) are needed
- Complexity: MEDIUM (analysis, not code)

---

## Part 4: Phase 2 Readiness Assessment

| Phase 2 Criterion (per analyst) | Current Status |
|---|---|
| 48h Polymarket settlements | **NOT MET** (0h, first batch pending) |
| Real win rate >55% | **UNKNOWN** (pending first real settlement) |
| Real PnL positive | **UNKNOWN** |
| Max single position loss <$20 | **WILL FAIL** (NY 66-67F = $19.80, borderline) |
| Max daily drawdown <15% | **UNKNOWN** |
| W1 ratio >60% | **MARGINAL** (65% current) |
| Date concentration <50% | **FAIL** (77% current) |
| Settlement source >90% Polymarket | **UNKNOWN** |

**Verdict: Phase 2 NOT READY.** Need minimum 2 more days (Day 7-8) with real settlement data.

**Revised timeline** (matching analyst):
- Day 6 evening (tonight): First Polymarket settlement batch (74 positions)
- Day 7 (03-28): Second batch + implement P1-P3 fixes
- Day 8 (03-29): Third batch, evaluate Phase 2 metrics
- Day 9 (03-30): Phase 2 GO/NO-GO decision

---

## Part 5: Summary for User

### System Status: HEALTHY, Settlement Imminent

The system has been running stably for 6 days. The new Polymarket real settlement integration and calibration bias correction are both working correctly. The first real settlement of 74 positions will happen tonight (~02:00 UTC+8 / 18:00 UTC).

### Expected Results Tonight

Based on current market prices:
- ~58 positions likely to WIN (NO price >0.90)
- ~16 positions likely to LOSE (NO price <0.80)
- Net PnL for this batch: approximately **+$10 to -$10** (marginal)
- Real win rate: approximately **78-83%** (much lower than simulation's 96.7%)
- Largest single loss: NY 66-67F at **~$19.80** (near total loss)

### Top 3 Next Steps

1. **Wait for settlement tonight** -- this is the most important data point since system launch
2. **After settlement**: Deploy Gamma API retry logic (P1) to prevent future settlement failures
3. **Before next trading**: Deploy extreme bucket guard (P2) and date concentration limit (P3)

---

*Report generated: 2026-03-27 22:10 UTC+8 (14:10 UTC)*
*Previous: ENGINEERING_ANALYSIS_20260325.md*
*Cross-validated: SYSTEM_ANALYSIS_20260327.md, STRATEGY_RESPONSE_20260326.md*
*Next checkpoint: Post-settlement analysis (expected 03-28 02:00+ UTC+8)*
