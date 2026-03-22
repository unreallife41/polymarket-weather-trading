// ============================================================
// Kelly Criterion Position Sizing
// ============================================================

/**
 * Input parameters for Kelly position sizing
 */
export interface KellyInput {
  edge: number;              // Edge in cents (e.g., 5.2 means 5.2 cent edge)
  marketPrice: number;       // Market price (0-1)
  bankroll: number;          // Available capital in USDC
  kellyMultiplier?: number;  // Fraction of Kelly to use (default 0.25 = quarter Kelly)
  maxPositionPct?: number;   // Max position as fraction of bankroll (default 0.025 = 2.5%)
  minOrderSize?: number;     // Minimum order size in USDC (default 1)
}

/**
 * Output from Kelly position sizing
 */
export interface KellySizing {
  size: number;              // Recommended position size in USDC
  kellyFraction: number;     // Raw Kelly fraction (before multiplier)
  adjustedFraction: number;  // After applying multiplier
  limitReason?: string;      // Why size was limited (if applicable)
}

/**
 * Calculate position size using Kelly criterion
 *
 * Formula:
 * - Kelly fraction = (edge/100) / (1 - marketPrice)
 * - Adjusted fraction = Kelly fraction * kellyMultiplier
 * - Raw size = bankroll * adjusted fraction
 * - Final size = max(minOrderSize, min(raw size, bankroll * maxPositionPct))
 *
 * If calculated size < minOrderSize, return 0 (skip trade)
 *
 * @param input - Kelly input parameters
 * @returns Position sizing recommendation
 */
export function calculateKellySize(input: KellyInput): KellySizing {
  const {
    edge,
    marketPrice,
    bankroll,
    kellyMultiplier = 0.25,
    maxPositionPct = 0.025,
    minOrderSize = 1,
  } = input;

  // Validation: if bankroll is zero or negative, return zero size (don't crash)
  if (bankroll <= 0) {
    return {
      size: 0,
      kellyFraction: 0,
      adjustedFraction: 0,
      limitReason: `No available capital (bankroll=$${bankroll.toFixed(2)})`,
    };
  }

  if (marketPrice < 0 || marketPrice > 1) {
    throw new Error('Market price must be between 0 and 1');
  }

  if (kellyMultiplier <= 0) {
    throw new Error('Kelly multiplier must be positive');
  }

  if (maxPositionPct <= 0 || maxPositionPct > 1) {
    throw new Error('Max position % must be between 0 and 1');
  }

  if (minOrderSize < 0) {
    throw new Error('Min order size must be non-negative');
  }

  // If edge is zero or negative, no trade
  if (edge <= 0) {
    return {
      size: 0,
      kellyFraction: 0,
      adjustedFraction: 0,
      limitReason: 'No positive edge',
    };
  }

  // Calculate Kelly fraction
  // f = (p - q) / b = edge / (1 - marketPrice)
  // where edge is in decimal form (edge/100)
  const edgeDecimal = edge / 100;
  const kellyFraction = edgeDecimal / (1 - marketPrice);

  // Apply Kelly multiplier for risk management
  const adjustedFraction = kellyFraction * kellyMultiplier;

  // Calculate raw position size
  let rawSize = bankroll * adjustedFraction;

  // Apply maximum position limit
  const maxPosition = bankroll * maxPositionPct;
  let limitReason: string | undefined;

  if (rawSize > maxPosition) {
    rawSize = maxPosition;
    limitReason = `Capped at ${(maxPositionPct * 100).toFixed(1)}% of bankroll`;
  }

  // Round to 2 decimal places (USDC has 6 decimals but we work in whole cents)
  rawSize = Math.floor(rawSize * 100) / 100;

  // Check minimum order size
  if (rawSize < minOrderSize) {
    return {
      size: 0,
      kellyFraction,
      adjustedFraction,
      limitReason: `Below minimum order size ($${minOrderSize})`,
    };
  }

  // Ensure we don't exceed bankroll
  if (rawSize > bankroll) {
    rawSize = bankroll;
    limitReason = 'Capped at available bankroll';
  }

  return {
    size: rawSize,
    kellyFraction,
    adjustedFraction,
    limitReason,
  };
}

/**
 * Calculate expected value of a bet
 *
 * EV = (winProbability * payout) - (lossProbability * stake)
 *
 * @param winProbability - Probability of winning (0-1)
 * @param payout - Payout if win (in USDC)
 * @param stake - Amount risked (in USDC)
 * @returns Expected value in USDC
 */
export function calculateExpectedValue(
  winProbability: number,
  payout: number,
  stake: number
): number {
  if (winProbability < 0 || winProbability > 1) {
    throw new Error('Win probability must be between 0 and 1');
  }

  const lossProbability = 1 - winProbability;
  const ev = (winProbability * payout) - (lossProbability * stake);

  return ev;
}

/**
 * Calculate required edge for a given Kelly fraction
 * Useful for determining minimum edge thresholds
 *
 * @param kellyFraction - Desired Kelly fraction
 * @param marketPrice - Market price (0-1)
 * @returns Required edge in cents
 */
export function requiredEdgeForKelly(
  kellyFraction: number,
  marketPrice: number
): number {
  if (marketPrice < 0 || marketPrice > 1) {
    throw new Error('Market price must be between 0 and 1');
  }

  const edgeDecimal = kellyFraction * (1 - marketPrice);
  return edgeDecimal * 100;
}
