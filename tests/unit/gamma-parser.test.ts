import { parseEventSlug, parseMarketSlug } from '../../src/services/polymarket/GammaClient';

describe('parseEventSlug', () => {
  test('parses NYC event slug', () => {
    const result = parseEventSlug('highest-temperature-in-nyc-on-march-22-2026');
    expect(result).toEqual({ city: 'nyc', date: '2026-03-22' });
  });

  test('parses multi-word city slug', () => {
    const result = parseEventSlug('highest-temperature-in-mexico-city-on-january-5-2026');
    expect(result).toEqual({ city: 'mexico-city', date: '2026-01-05' });
  });

  test('parses single-digit day with padding', () => {
    const result = parseEventSlug('highest-temperature-in-london-on-april-3-2026');
    expect(result).toEqual({ city: 'london', date: '2026-04-03' });
  });

  test('parses December date', () => {
    const result = parseEventSlug('highest-temperature-in-tokyo-on-december-25-2026');
    expect(result).toEqual({ city: 'tokyo', date: '2026-12-25' });
  });

  test('returns null for non-weather slug', () => {
    const result = parseEventSlug('will-bitcoin-hit-100k');
    expect(result).toBeNull();
  });

  test('returns null for invalid month', () => {
    const result = parseEventSlug('highest-temperature-in-nyc-on-foobar-22-2026');
    expect(result).toBeNull();
  });

  test('returns null for empty string', () => {
    const result = parseEventSlug('');
    expect(result).toBeNull();
  });
});

describe('parseMarketSlug', () => {
  test('parses single Celsius bucket', () => {
    const result = parseMarketSlug(
      'highest-temperature-in-tokyo-on-march-22-2026-13c',
      'tokyo'
    );
    expect(result).toEqual({
      type: 'single',
      low: 13,
      high: 13,
      unit: 'C',
      label: '13°C',
    });
  });

  test('parses Celsius lower bound', () => {
    const result = parseMarketSlug(
      'highest-temperature-in-london-on-march-22-2026-4corbelow',
      'london'
    );
    expect(result).toEqual({
      type: 'lower_bound',
      low: -Infinity,
      high: 4,
      unit: 'C',
      label: '4°C or below',
    });
  });

  test('parses Celsius upper bound', () => {
    const result = parseMarketSlug(
      'highest-temperature-in-seoul-on-march-22-2026-14corhigher',
      'seoul'
    );
    expect(result).toEqual({
      type: 'upper_bound',
      low: 14,
      high: Infinity,
      unit: 'C',
      label: '14°C or higher',
    });
  });

  test('parses Fahrenheit range bucket', () => {
    const result = parseMarketSlug(
      'highest-temperature-in-nyc-on-march-22-2026-56-57f',
      'nyc'
    );
    expect(result).toEqual({
      type: 'range',
      low: 56,
      high: 57,
      unit: 'F',
      label: '56-57°F',
    });
  });

  test('parses Fahrenheit lower bound', () => {
    const result = parseMarketSlug(
      'highest-temperature-in-chicago-on-march-22-2026-53forbelow',
      'chicago'
    );
    expect(result).toEqual({
      type: 'lower_bound',
      low: -Infinity,
      high: 53,
      unit: 'F',
      label: '53°F or below',
    });
  });

  test('parses Fahrenheit upper bound', () => {
    const result = parseMarketSlug(
      'highest-temperature-in-miami-on-march-22-2026-88forhigher',
      'miami'
    );
    expect(result).toEqual({
      type: 'upper_bound',
      low: 88,
      high: Infinity,
      unit: 'F',
      label: '88°F or higher',
    });
  });

  test('returns null for unrecognized pattern', () => {
    const result = parseMarketSlug(
      'highest-temperature-in-nyc-on-march-22-2026-unknown',
      'nyc'
    );
    expect(result).toBeNull();
  });
});
