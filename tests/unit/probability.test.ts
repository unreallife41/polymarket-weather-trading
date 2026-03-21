import { normalCDF, calculateTemperatureProbabilities, calculateEdge } from '../../src/math/probability';
import { TemperatureBucket } from '../../src/types';

describe('normalCDF', () => {
  test('CDF at 0 should be 0.5', () => {
    expect(normalCDF(0)).toBeCloseTo(0.5, 5);
  });

  test('CDF at large positive value should approach 1', () => {
    expect(normalCDF(5)).toBeCloseTo(1.0, 4);
  });

  test('CDF at large negative value should approach 0', () => {
    expect(normalCDF(-5)).toBeCloseTo(0.0, 4);
  });

  test('CDF at 1.96 should be ~0.975', () => {
    expect(normalCDF(1.96)).toBeCloseTo(0.975, 2);
  });

  test('CDF at -1.96 should be ~0.025', () => {
    expect(normalCDF(-1.96)).toBeCloseTo(0.025, 2);
  });

  test('CDF is monotonically increasing', () => {
    const values = [-3, -2, -1, 0, 1, 2, 3];
    for (let i = 1; i < values.length; i++) {
      expect(normalCDF(values[i])).toBeGreaterThan(normalCDF(values[i - 1]));
    }
  });

  test('edge cases: extreme values', () => {
    expect(normalCDF(-11)).toBe(0);
    expect(normalCDF(11)).toBe(1);
  });
});

describe('calculateTemperatureProbabilities', () => {
  // Single °C buckets: 10°C through 14°C
  const celsiusBuckets: TemperatureBucket[] = [
    { type: 'lower_bound', low: -Infinity, high: 10, unit: 'C', label: '10°C or below' },
    { type: 'single', low: 11, high: 11, unit: 'C', label: '11°C' },
    { type: 'single', low: 12, high: 12, unit: 'C', label: '12°C' },
    { type: 'single', low: 13, high: 13, unit: 'C', label: '13°C' },
    { type: 'upper_bound', low: 14, high: Infinity, unit: 'C', label: '14°C or higher' },
  ];

  test('probabilities sum to 1 for Celsius buckets', () => {
    const probs = calculateTemperatureProbabilities(12, 2.0, 'C', celsiusBuckets);
    const sum = probs.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1.0, 5);
  });

  test('forecast temperature bucket has high probability', () => {
    const probs = calculateTemperatureProbabilities(12, 2.0, 'C', celsiusBuckets);
    // Index 2 is 12°C (the forecast temp) - should be significant
    // Boundary buckets capture full tails so may be larger
    expect(probs[2]).toBeGreaterThan(0.15);
  });

  test('lower sigma concentrates probability at forecast', () => {
    const probsWide = calculateTemperatureProbabilities(12, 3.0, 'C', celsiusBuckets);
    const probsNarrow = calculateTemperatureProbabilities(12, 1.0, 'C', celsiusBuckets);
    // Narrow sigma should have higher peak probability
    expect(probsNarrow[2]).toBeGreaterThan(probsWide[2]);
  });

  test('boundary buckets capture tails', () => {
    const probs = calculateTemperatureProbabilities(12, 2.0, 'C', celsiusBuckets);
    // Lower bound should have some probability
    expect(probs[0]).toBeGreaterThan(0);
    // Upper bound should have some probability
    expect(probs[4]).toBeGreaterThan(0);
  });

  // Fahrenheit range buckets: 54-55°F through 60-61°F
  const fahrenheitBuckets: TemperatureBucket[] = [
    { type: 'lower_bound', low: -Infinity, high: 53, unit: 'F', label: '53°F or below' },
    { type: 'range', low: 54, high: 55, unit: 'F', label: '54-55°F' },
    { type: 'range', low: 56, high: 57, unit: 'F', label: '56-57°F' },
    { type: 'range', low: 58, high: 59, unit: 'F', label: '58-59°F' },
    { type: 'upper_bound', low: 60, high: Infinity, unit: 'F', label: '60°F or higher' },
  ];

  test('probabilities sum to 1 for Fahrenheit buckets', () => {
    const probs = calculateTemperatureProbabilities(57, 3.5, 'F', fahrenheitBuckets);
    const sum = probs.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1.0, 5);
  });

  test('range buckets have higher probability than single degree', () => {
    // 2°F range should capture more probability than a 1°C single at same sigma
    const probsF = calculateTemperatureProbabilities(57, 3.5, 'F', fahrenheitBuckets);
    const probsC = calculateTemperatureProbabilities(14, 2.0, 'C', celsiusBuckets);
    // The peak bucket for F (56-57) should be higher than peak for C (single degree)
    // because it covers 2 degrees vs 1
    expect(probsF[2]).toBeGreaterThan(probsC[2]);
  });

  test('far-from-forecast buckets have lower probability', () => {
    // Forecast 57°F, sigma 3.5 → lower_bound bucket should be less than center
    const probs = calculateTemperatureProbabilities(57, 3.5, 'F', fahrenheitBuckets);
    // Lower bound (53°F or below) should be less than the center bucket (56-57°F)
    expect(probs[0]).toBeLessThan(probs[2]);
  });

  test('throws on sigma <= 0', () => {
    expect(() => {
      calculateTemperatureProbabilities(12, 0, 'C', celsiusBuckets);
    }).toThrow('Sigma must be positive');
  });

  test('throws on unit mismatch', () => {
    expect(() => {
      calculateTemperatureProbabilities(57, 3.5, 'F', celsiusBuckets);
    }).toThrow('Bucket unit C does not match forecast unit F');
  });

  test('returns empty array for empty buckets', () => {
    const result = calculateTemperatureProbabilities(12, 2.0, 'C', []);
    expect(result).toEqual([]);
  });
});

describe('calculateEdge', () => {
  test('positive edge when forecast NO > market NO', () => {
    // Forecast says 95% NO, market is priced at 90% NO
    const edge = calculateEdge(0.05, 0.90);
    expect(edge).toBeCloseTo(5.0, 1);
  });

  test('negative edge when forecast NO < market NO', () => {
    // Forecast says 85% NO, market is priced at 90% NO
    const edge = calculateEdge(0.15, 0.90);
    expect(edge).toBeCloseTo(-5.0, 1);
  });

  test('zero edge when forecast matches market', () => {
    const edge = calculateEdge(0.10, 0.90);
    expect(edge).toBeCloseTo(0, 5);
  });

  test('large edge for very unlikely bucket', () => {
    // Forecast says 1% YES, market NO at 0.85
    const edge = calculateEdge(0.01, 0.85);
    expect(edge).toBeCloseTo(14.0, 1);
  });

  test('throws on invalid forecast probability', () => {
    expect(() => calculateEdge(-0.1, 0.9)).toThrow();
    expect(() => calculateEdge(1.1, 0.9)).toThrow();
  });

  test('throws on invalid market price', () => {
    expect(() => calculateEdge(0.1, -0.1)).toThrow();
    expect(() => calculateEdge(0.1, 1.1)).toThrow();
  });
});
