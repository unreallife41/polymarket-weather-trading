# Strategy Analyst Review: Post-Deployment Verification

**Date:** 2026-03-28
**Author:** Strategy Analyst (Capy)
**Scope:** Verify engineer's deployment of source variance buffer (P0) and review all systems for omissions

---

## Issue 1: Source Variance Buffer NOT Running on Production [CRITICAL]

**Status: NOT DEPLOYED despite commit cb80ab6 being present in repo**

### Evidence

The commit `cb80ab6` ("feat: add source variance buffer to sigma calculation") exists in git, but the production server is **still running the old code**. This was verified by mathematical cross-validation:

| City | rawSigma | MAE | Old Formula | New Formula (w/ sourceVar) | **Actual Running** |
|---|---|---|---|---|---|
| London | 2.00 | 2.06 | **2.04** | 3.29 | **2.04 = OLD** |
| Seoul | 2.00 | 1.67 | **2.03** | 3.20 | **2.03 = OLD** |
| Chengdu | 2.00 | 3.59 | **2.07** | 3.61 | **2.07 = OLD** |
| New York | 3.50 | 4.85 | **3.67** | 5.05 | **3.67 = OLD** |
| Chicago | 3.50 | 5.31 | **3.69** | 5.19 | **3.69 = OLD** |

**Verification method:**
- Old: `calibratedSigma = rawSigma * min(1 + MAE/100, 1.3)`
- New: `calibratedSigma = sqrt((rawSigma * min(1 + MAE/rawSigma * 0.3, 1.5))^2 + sourceVar^2)`
- All 5 cities match the OLD formula exactly

**Root cause:** The code was committed to GitHub but the production service was not restarted. The systemd service (`polymarket-oracle.service` or equivalent) needs to be rebuilt (`npm run build`) and restarted to pick up the new code.

**Required action:** On the production server:
```bash
cd /root/codes/polymarket-weather-trading  # or wherever deployed
git pull
npm run build
sudo systemctl restart polymarket-weather.service
```

### Impact Assessment

Without the source variance buffer, the system is making trades with sigma values that are 35-60% too narrow for international cities. This means:
- Extreme bucket guard (P2) is using tighter sigma distances, allowing some borderline trades through
- Risk of Chengdu-type losses (data source discrepancy) is NOT mitigated
- The fix addresses our most critical strategic vulnerability and must be deployed ASAP

---

## Issue 2: 21 Positions Still Waiting for Polymarket Resolution [MONITOR]

**Status: 15 hours since expiry, 24h timeout in 9 hours**

| City | Positions | Risk Level | Unrealized PnL |
|---|---|---|---|
| Sao Paulo | 5 | LOW | ~+$5 (NO prices high) |
| Toronto | 3 | **HIGH** (0C at $0.003) | **-$3.16** (near total loss on 1) |
| Atlanta | 3 | **CRITICAL** (82-83F at $0.001) | **-$32.41** |
| Chicago | 3 | **HIGH** (44-45F at $0.002) | **-$18.39** |
| Los Angeles | 3 | MEDIUM | ~-$2 |
| London | 2 | LOW | ~+$2 |
| Hong Kong | 1 | LOW | ~+$1 |
| New York | 1 | **CRITICAL** (66-67F at $0.001) | **-$19.79** |

**Expected outcome when resolved:** ~-$73 to -$80 additional losses (Atlanta, NY, Chicago, Toronto 0C are near-certain total losses).

**Fallback at 24h timeout (03-28 ~12:00 UTC = 20:00 UTC+8):** If Polymarket still hasn't resolved, system falls to Open-Meteo actual temp, then simulation. The fallback chain is correctly implemented (reviewed SettlementProcessor.ts lines 140-264).

**No action needed** -- the system will handle this automatically. But these losses will significantly impact today's PnL.

---

## Issue 3: Execute-Level Extreme Bucket Guard -- Range Bucket Inconsistency [MINOR BUG]

**File:** `src/core/WeatherEngine.ts`, line 259

The P2 extreme bucket guard has 3 rules:
- **Rule 1 (W1/W2):** forecastProbability > 0.08 -> reject
- **Rule 2 (W1/W2):** noPrice > 0.92 AND sigmaDistance < 4 -> reject
- **Rule 3 (execute):** size > $15 AND sigmaDistance < 3.5 -> reject

Rule 3 calculates bucket temperature using `signal.bucket.low` for `range` type buckets, while Rules 1 and 2 use the midpoint `(low + high) / 2`. This inconsistency means Rule 3 may calculate a falsely larger sigma distance for range buckets, potentially allowing through a large position that should be blocked.

**Impact:** Low in practice. Rule 3 only triggers on positions >$15, and with current capital levels most positions are <$15. Also, Rules 1 and 2 would have already filtered truly dangerous signals before reaching Rule 3.

**Recommended fix:** Align Rule 3 bucket temp calculation with Rules 1/2 (use midpoint for range buckets).

---

## Issue 4: noTokenId Placeholder [PRE-LIVE BLOCKER]

**File:** `src/core/WeatherEngine.ts`, line 289

```typescript
const noTokenId = signal.marketId; // In production this would be the actual NO token ID
```

The order book quality check uses `marketId` instead of the actual NO token ID. In simulation mode this is harmless (CLOB fetch returns null, silently bypassed). But this MUST be fixed before any live or shadow mode deployment.

**Impact:** None in simulation. Blocker for Phase 2 live/shadow.

---

## Issue 5: New Code Sigma Impact -- Is It Too Aggressive? [REVIEW]

When the source variance buffer IS deployed, sigma values will increase significantly:

| City | Current Sigma | New Sigma | Change |
|---|---|---|---|
| London | 2.04 | 3.29 | **+61%** |
| Seoul | 2.03 | 3.20 | **+58%** |
| Chengdu | 2.07 | 3.61 | **+74%** |
| New York | 3.67 | 5.05 | **+38%** |
| Chicago | 3.69 | 5.19 | **+41%** |

This is a **massive increase** in sigma, which will:
1. Push more buckets outside the 4-sigma boundary, triggering more P2 rejections
2. Reduce forecast probability for each bucket (wider distribution = lower per-bucket prob)
3. Generate fewer signals overall
4. Make remaining signals more conservative (higher confidence)

**Concern:** With New York going from sigma 3.67 to 5.05, many previously tradeable buckets (5-7F from forecast) will now be within ~1-1.5 sigma, making them untradeable. This could dramatically reduce trade volume.

**Recommendation:** The `sourceVarianceC = 2.0` and `sourceVarianceF = 1.0` values were chosen based on the Chengdu 3C+ gap. But this was a single data point. Consider:
- Starting with `sourceVarianceC = 1.5` and `sourceVarianceF = 0.75` (more conservative increase)
- Monitoring trade volume for 24h after deployment
- Adjusting up to 2.0/1.0 if trade volume remains healthy

Alternatively, if the engineer already deployed with 2.0/1.0 and the system generates enough signals (>15 per cycle), keep it.

---

## Issue 6: Calibration Sample Counts [INFORMATIONAL]

Current calibration data quality:

| Tier | Criteria | Cities |
|---|---|---|
| **Reliable** (>= 10 samples) | Trust calibration | Toronto (11), New York (17), Chicago (30), Seoul (14) |
| **Directional** (5-9 samples) | Use as reference | Paris (8), Sao Paulo (6) |
| **Unreliable** (< 5 samples) | Raw sigma preferred | London (2), Buenos Aires (3), Ankara (2) |

The Polymarket settlements will rapidly improve sample counts. After today's remaining 21 positions resolve + tomorrow's 03-28 batch (41 positions), most cities will reach the "Directional" tier.

---

## Summary: Complete Issue List

| # | Issue | Severity | Status | Action Required |
|---|---|---|---|---|
| 1 | Source variance buffer not deployed | **CRITICAL** | Code exists, not running | Restart production service |
| 2 | 21 positions waiting for resolution | MONITOR | 15h/24h elapsed | Automatic, no action |
| 3 | Range bucket Rule 3 inconsistency | MINOR | Bug in execute guard | Fix bucket temp calc |
| 4 | noTokenId placeholder | PRE-LIVE | Blocks Phase 2 live | Fix before shadow/live |
| 5 | Sigma increase may reduce trade volume | REVIEW | Pending deployment | Monitor after restart |
| 6 | Low calibration samples for some cities | INFO | Improving with each batch | No immediate action |

**Top Priority: Issue #1 -- the production server must be restarted to activate the source variance buffer.**

---

*Report generated: 2026-03-28*
*Cross-validated: cb80ab6 source code vs. production log output*
*Next checkpoint: Post-restart verification (confirm calibratedSigma matches new formula)*
