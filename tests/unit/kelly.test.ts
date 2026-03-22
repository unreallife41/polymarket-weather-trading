import { calculateKellySize, calculateExpectedValue, requiredEdgeForKelly } from '../../src/math/kelly';

describe('calculateKellySize', () => {
  const defaultInput = {
    edge: 5.0,           // 5 cent edge
    marketPrice: 0.90,   // NO price 90c
    bankroll: 1000,
  };

  test('positive edge produces positive size', () => {
    const result = calculateKellySize(defaultInput);
    expect(result.size).toBeGreaterThan(0);
  });

  test('zero edge produces zero size', () => {
    const result = calculateKellySize({ ...defaultInput, edge: 0 });
    expect(result.size).toBe(0);
    expect(result.limitReason).toBe('No positive edge');
  });

  test('negative edge produces zero size', () => {
    const result = calculateKellySize({ ...defaultInput, edge: -3 });
    expect(result.size).toBe(0);
  });

  test('quarter Kelly applied by default', () => {
    const result = calculateKellySize(defaultInput);
    expect(result.adjustedFraction).toBeCloseTo(result.kellyFraction * 0.25, 5);
  });

  test('custom Kelly multiplier works', () => {
    const result = calculateKellySize({ ...defaultInput, kellyMultiplier: 0.5 });
    expect(result.adjustedFraction).toBeCloseTo(result.kellyFraction * 0.5, 5);
  });

  test('size capped at maxPositionPct', () => {
    // Very large edge should be capped
    const result = calculateKellySize({
      edge: 50,
      marketPrice: 0.5,
      bankroll: 1000,
      maxPositionPct: 0.025,
    });
    expect(result.size).toBeLessThanOrEqual(25); // 2.5% of 1000
  });

  test('size below minimum returns 0', () => {
    // Very small edge → very small position
    const result = calculateKellySize({
      edge: 0.1,
      marketPrice: 0.90,
      bankroll: 100,
      minOrderSize: 5,
    });
    expect(result.size).toBe(0);
    expect(result.limitReason).toContain('minimum order size');
  });

  test('Kelly fraction calculation is correct', () => {
    // f = (edge/100) / (1 - marketPrice)
    // f = 0.05 / 0.10 = 0.50
    const result = calculateKellySize({
      edge: 5,
      marketPrice: 0.90,
      bankroll: 1000,
    });
    expect(result.kellyFraction).toBeCloseTo(0.5, 3);
  });

  test('returns zero size on zero bankroll (graceful handling)', () => {
    const result = calculateKellySize({ ...defaultInput, bankroll: 0 });
    expect(result.size).toBe(0);
    expect(result.limitReason).toContain('No available capital');
  });

  test('returns zero size on negative bankroll (graceful handling)', () => {
    const result = calculateKellySize({ ...defaultInput, bankroll: -100 });
    expect(result.size).toBe(0);
    expect(result.limitReason).toContain('No available capital');
  });

  test('throws on invalid market price', () => {
    expect(() => calculateKellySize({ ...defaultInput, marketPrice: -0.1 })).toThrow();
    expect(() => calculateKellySize({ ...defaultInput, marketPrice: 1.1 })).toThrow();
  });
});

describe('calculateExpectedValue', () => {
  test('positive EV for edge bet', () => {
    // 95% win probability, $1 payout, $0.90 stake
    const ev = calculateExpectedValue(0.95, 1.0, 0.90);
    expect(ev).toBeGreaterThan(0);
  });

  test('negative EV for overpriced bet', () => {
    // 30% win probability, $1 payout, $2 stake
    // EV = 0.3 * 1.0 - 0.7 * 2.0 = 0.3 - 1.4 = -1.1
    const ev = calculateExpectedValue(0.30, 1.0, 2.0);
    expect(ev).toBeLessThan(0);
  });

  test('zero EV for fair bet', () => {
    // 50% win, $1 payout, $1 stake → EV = 0.5*1 - 0.5*1 = 0
    const ev = calculateExpectedValue(0.5, 1.0, 1.0);
    expect(ev).toBeCloseTo(0, 5);
  });

  test('throws on invalid probability', () => {
    expect(() => calculateExpectedValue(-0.1, 1, 0.5)).toThrow();
    expect(() => calculateExpectedValue(1.1, 1, 0.5)).toThrow();
  });
});

describe('requiredEdgeForKelly', () => {
  test('higher Kelly fraction requires more edge', () => {
    const edge1 = requiredEdgeForKelly(0.1, 0.90);
    const edge2 = requiredEdgeForKelly(0.5, 0.90);
    expect(edge2).toBeGreaterThan(edge1);
  });

  test('calculation matches formula', () => {
    // edge = kellyFraction * (1 - marketPrice) * 100
    // edge = 0.5 * 0.1 * 100 = 5 cents
    const edge = requiredEdgeForKelly(0.5, 0.90);
    expect(edge).toBeCloseTo(5.0, 3);
  });
});
