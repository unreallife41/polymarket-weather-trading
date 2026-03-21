// ============================================================
// Probability Calculations for Temperature Markets
// ============================================================

import { TemperatureBucket, TempUnit } from '../types';

/**
 * Standard normal cumulative distribution function (CDF)
 * Approximation using Abramowitz & Stegun formula (1964)
 * Accurate to within 7.5e-8 for all x
 *
 * @param x - Value in standard normal space
 * @returns Probability P(Z <= x)
 */
export function normalCDF(x: number): number {
  // Handle edge cases
  if (x < -10) return 0;
  if (x > 10) return 1;

  // Coefficients for Abramowitz & Stegun approximation
  const b1 = 0.319381530;
  const b2 = -0.356563782;
  const b3 = 1.781477937;
  const b4 = -1.821255978;
  const b5 = 1.330274429;
  const p = 0.2316419;
  const c = 0.39894228;

  if (x >= 0) {
    const t = 1.0 / (1.0 + p * x);
    return 1 - c * Math.exp(-x * x / 2) * t *
      (t * (t * (t * (t * b5 + b4) + b3) + b2) + b1);
  } else {
    const t = 1.0 / (1.0 - p * x);
    return c * Math.exp(-x * x / 2) * t *
      (t * (t * (t * (t * b5 + b4) + b3) + b2) + b1);
  }
}

/**
 * Calculate probabilities for each temperature bucket based on forecast
 *
 * Probability model:
 * - Single bucket (°C): P = Phi((N+0.5-mu)/sigma) - Phi((N-0.5-mu)/sigma)
 * - Range bucket (°F): P = Phi((high+0.5-mu)/sigma) - Phi((low-0.5-mu)/sigma)
 * - Lower bound: P = Phi((N+0.5-mu)/sigma)
 * - Upper bound: P = 1 - Phi((N-0.5-mu)/sigma)
 *
 * @param forecastMax - Forecast maximum temperature (°C or °F)
 * @param sigma - Standard deviation (uncertainty)
 * @param unit - Temperature unit ('C' or 'F')
 * @param buckets - Market temperature buckets
 * @returns Array of probabilities (same order as buckets), normalized to sum=1
 */
export function calculateTemperatureProbabilities(
  forecastMax: number,
  sigma: number,
  unit: TempUnit,
  buckets: TemperatureBucket[]
): number[] {
  if (sigma <= 0) {
    throw new Error('Sigma must be positive');
  }

  if (buckets.length === 0) {
    return [];
  }

  // Validate bucket units match forecast unit
  for (const bucket of buckets) {
    if (bucket.unit !== unit) {
      throw new Error(`Bucket unit ${bucket.unit} does not match forecast unit ${unit}`);
    }
  }

  const probabilities: number[] = [];

  for (const bucket of buckets) {
    let probability: number;

    switch (bucket.type) {
      case 'single': {
        // Single degree bucket (e.g., 13°C)
        // P = Phi((N+0.5-mu)/sigma) - Phi((N-0.5-mu)/sigma)
        const temp = bucket.low; // low === high for single
        const zUpper = (temp + 0.5 - forecastMax) / sigma;
        const zLower = (temp - 0.5 - forecastMax) / sigma;
        probability = normalCDF(zUpper) - normalCDF(zLower);
        break;
      }

      case 'range': {
        // Range bucket (e.g., 56-57°F)
        // P = Phi((high+0.5-mu)/sigma) - Phi((low-0.5-mu)/sigma)
        const zUpper = (bucket.high + 0.5 - forecastMax) / sigma;
        const zLower = (bucket.low - 0.5 - forecastMax) / sigma;
        probability = normalCDF(zUpper) - normalCDF(zLower);
        break;
      }

      case 'lower_bound': {
        // "N°X or below" boundary bucket
        // P = Phi((N+0.5-mu)/sigma)
        const temp = bucket.high; // Use high as the boundary
        const z = (temp + 0.5 - forecastMax) / sigma;
        probability = normalCDF(z);
        break;
      }

      case 'upper_bound': {
        // "N°X or higher" boundary bucket
        // P = 1 - Phi((N-0.5-mu)/sigma)
        const temp = bucket.low; // Use low as the boundary
        const z = (temp - 0.5 - forecastMax) / sigma;
        probability = 1 - normalCDF(z);
        break;
      }

      default: {
        const exhaustive: never = bucket.type;
        throw new Error(`Unknown bucket type: ${exhaustive}`);
      }
    }

    // Ensure probability is in valid range [0, 1]
    probability = Math.max(0, Math.min(1, probability));
    probabilities.push(probability);
  }

  // Normalize probabilities to sum to 1
  const sum = probabilities.reduce((acc, p) => acc + p, 0);

  if (sum === 0) {
    // Edge case: all probabilities are zero (shouldn't happen with proper sigma)
    // Assign equal probability to all buckets
    return buckets.map(() => 1 / buckets.length);
  }

  return probabilities.map(p => p / sum);
}

/**
 * Calculate edge in cents for a NO trade
 *
 * Edge = (forecastImpliedNo - marketNoPrice) * 100
 *
 * Positive edge means our forecast suggests NO is underpriced
 *
 * @param forecastProbability - Our forecast probability for YES outcome
 * @param marketNoPrice - Current NO price in the market (0-1)
 * @returns Edge in cents
 */
export function calculateEdge(
  forecastProbability: number,
  marketNoPrice: number
): number {
  if (forecastProbability < 0 || forecastProbability > 1) {
    throw new Error('Forecast probability must be between 0 and 1');
  }

  if (marketNoPrice < 0 || marketNoPrice > 1) {
    throw new Error('Market NO price must be between 0 and 1');
  }

  // Forecast-implied NO probability
  const forecastImpliedNo = 1 - forecastProbability;

  // Edge in cents (multiply by 100)
  const edgeCents = (forecastImpliedNo - marketNoPrice) * 100;

  return edgeCents;
}

/**
 * Calculate market-implied probability from price
 *
 * @param price - Market price (0-1)
 * @returns Implied probability (0-1)
 */
export function marketImpliedProbability(price: number): number {
  if (price < 0 || price > 1) {
    throw new Error('Price must be between 0 and 1');
  }
  return price;
}
