# Strategy Analyst Response to Engineering Analysis - Day 6

**Date:** 2026-03-27
**Author:** Strategy Analyst (Capy)
**Cross-references:** ENGINEERING_ANALYSIS_20260327.md, SYSTEM_ANALYSIS_20260327.md

---

## Overall Assessment

Engineering report is accurate, thorough, and well-prioritized. **No disagreements.** Five supplementary points follow.

---

## Supplement 1: Settlement Summary Log Bug -- Agree

Engineering identified that the settlement summary logs `settled: 74` when all 74 were deferred (`wait-early`). This is misleading and was missed in my Day 6 report.

**Agree with P4 fix. Suggested log format:**
```
{"checked":74, "settled":0, "waitEarly":74, "wins":0, "losses":0}
```

---

## Supplement 2: Extreme Bucket Guard -- More Precise Definition

Engineering recommends: `|bucket - forecastMax| < 3*sigma` -> require minimum 15-cent edge. Direction is correct. I recommend a more complete rule set:

### Proposed BUY_NO Signal Filter (Strategy Layer)

**Hard reject if ANY of:**
1. `forecastProb > 8%` -- probability too high, tail risk unacceptable for BUY_NO
2. `noPrice > 0.92` AND `sigma_distance < 4` -- too expensive for the risk proximity
3. `cost_per_position > $15` AND `sigma_distance < 3.5` -- large bets require wider margin

**Soft caution (reduce size by 50%) if:**
4. `noPrice > 0.90` AND `sigma_distance < 4.5` -- borderline zone

### Retrospective Validation

| Loss Position | forecastProb | sigma_distance | noPrice | Would Filter Catch It? |
|---|---|---|---|---|
| NY 66-67F (forecast 54.5F, sigma 6.0F) | ~1.7% | 3.4 | $0.963 | **YES** -- Rule 2 ($0.963 > $0.92 AND 3.4 < 4) |
| Chengdu 24C+ (forecast 17C, sigma 2.0C) | ~0.3% | 3.5 | $0.965 | **YES** -- Rule 2 ($0.965 > $0.92 AND 3.5 < 4) |
| Atlanta 82-83F (forecast 84F, sigma 3.5F) | ~12% | 0.4 | $0.745 | **YES** -- Rule 1 (12% > 8%) |
| Chicago 42-43F (forecast 43F, sigma 3.5F) | ~20% | 0.1 | $0.760 | **YES** -- Rule 1 (20% > 8%) |
| Toronto 0C (forecast 7.8C, sigma 2.0C) | ~0.1% | 3.9 | $0.830 | No -- but loss is small ($1.72) |

**All 4 major losses would have been prevented.** Toronto is the only miss, but its loss is modest.

### Core Principle

BUY_NO is mathematically "small win, large loss" -- win $0.04-0.20 per share, lose $0.80-0.96 per share. The loss:win ratio is 4:1 to 24:1. This means we need the probability of the temperature landing in the bucket to be **extremely low** (<2-3%) for the bet to have positive expected value. The filter rules above enforce this constraint.

---

## Supplement 3: P2/P3 Deployment Timing -- URGENT

Engineering assigns P2 (extreme bucket guard) and P3 (date concentration limit) as "before next trading cycle." I recommend upgrading to **before tonight's settlement (18:00 UTC)**.

**Reason:** After the 74-position settlement, the system will have significant freed capital ($150-$200) and will immediately open 35-50 new positions. If P2 and P3 are not deployed before settlement, the new positions will be generated without:
- Extreme bucket filtering (risk of more NY/Chengdu-type losses)
- Date concentration limits (risk of 80%+ on a single date again)

**Timeline:**
- Settlement at ~18:00 UTC (02:00 UTC+8)
- Capital recycling starts ~18:05 UTC
- New trades open within 15 minutes of settlement

**Window of opportunity:** ~3.5 hours from now (14:30 -> 18:00 UTC). P2 and P3 are both LOW-MEDIUM complexity. If engineering can deploy both before settlement, the new trading batch will be properly protected.

If not feasible, **at minimum deploy P2 (extreme bucket guard)** -- this prevents the most catastrophic loss type. P3 (date concentration) is less urgent since post-settlement positions will naturally spread across 03-28, 03-29, 03-30.

---

## Supplement 4: Available Capital Adjustment

Engineering correctly notes that $228.21 available includes unrealized PnL. Post-settlement adjustment:

| Scenario | Estimated Available After Settlement |
|---|---|
| Optimistic (losses ~$35) | ~$365 ($228 + $172 freed - $35 losses) |
| Base case (losses ~$55) | ~$345 ($228 + $172 freed - $55 losses) |
| Pessimistic (losses ~$75) | ~$325 ($228 + $172 freed - $75 losses) |

In all scenarios, significant capital frees up for new trades. The trading engine will deploy this at 95% ratio, opening 35-50 new positions within one hour of settlement.

---

## Supplement 5: Calibration Data Quality Tiers

| Tier | Criteria | Cities | Recommendation |
|---|---|---|---|
| **Reliable** | samples >= 10 | Toronto (11), New York (13), Chicago (28) | Trust calibration for signal generation |
| **Directional** | samples 5-9 | Seoul (9), Chongqing (7), Sao Paulo (6), Tel Aviv (5) | Use as reference, do not over-weight |
| **Unreliable** | samples < 5 | Paris (4), Buenos Aires (2), London (2), Ankara (1) | **Do not rely on calibration**, use raw sigma |

### Tel Aviv Risk Flag

Tel Aviv shows -4.51C bias (systematic under-prediction) with only 5 samples. If this bias is real, our BUY_NO positions on Tel Aviv buckets near the actual temperature range face elevated risk. Current Tel Aviv positions are +$5.91 unrealized (safe), but this city needs monitoring.

**Recommendation:** Until Tel Aviv reaches 10+ calibration samples, apply a conservative sigma inflation of +1.5C (beyond the auto-calculated 3.4%) to account for calibration uncertainty.

---

## Supplement 6: Timeline Agreement with Added Checkpoint

I agree with engineering's Day 9 GO/NO-GO timeline. One addition:

| Day | Event | Checkpoint |
|---|---|---|
| **Day 6 evening** | First Polymarket settlement (74 positions) | **Critical milestone** -- first real P&L data |
| **Day 7 morning** | Settlement analysis + deploy P1-P3 | **Add: calibration backtest** -- would corrected forecasts have avoided losses? |
| **Day 7 evening** | Second settlement (10 positions, 03-28) | Validate Gamma API + Open-Meteo on smaller batch |
| **Day 8** | Third settlement (12 positions, 03-29) + new batch | Evaluate new positions (with P2/P3 guards) |
| **Day 9** | Phase 2 GO/NO-GO | Require: >= 2 Polymarket batches, real win rate >55%, real PnL positive |

### Phase 2 GO/NO-GO Criteria (Confirmed)

All criteria must be met:
1. >= 2 settlement batches with `source=polymarket`
2. Real win rate >= 55% (across all Polymarket-settled positions)
3. Cumulative real PnL positive (excluding simulation settlements)
4. No single position loss > $20 (on new positions, legacy excluded)
5. Date concentration < 50% on any single target date
6. W1 ratio >= 60%
7. Gamma API success rate >= 90%

---

## Summary

| Topic | Status |
|---|---|
| Engineering analysis quality | Excellent, no corrections needed |
| Priority alignment | Full agreement on P1-P5 |
| Timing adjustment | **P2/P3 should deploy before 18:00 UTC if feasible** |
| Phase 2 timeline | Day 9 GO/NO-GO, with Day 7 morning checkpoint added |
| Loss prevention | Proposed 3-rule filter would have caught all 4 major losses |
| Calibration | Tier system for data quality, Tel Aviv risk flag |

**Next action: Wait for settlement (~18:00 UTC), then perform immediate post-settlement analysis.**

---

*Report generated: 2026-03-27*
*Cross-validated: ENGINEERING_ANALYSIS_20260327.md*
*Settlement countdown: ~3.5 hours*
