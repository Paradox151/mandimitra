import { describe, expect, it } from 'vitest';
import {
  arrivalPressure,
  dataQuality,
  detectAnomalies,
  estimateRoadDistanceKm,
  getWeekOfYear,
  latestMovingAverage,
  linearTrend,
  MANDIS,
  movingAverage,
  normalizeCropId,
  normalizeMandiId,
  seasonalityIndex,
  volatility,
  type PriceSeriesPoint,
} from '../../src/analytics/index.js';

function makeSeries(prices: number[], arrivals?: number[]): PriceSeriesPoint[] {
  const start = new Date('2026-01-05T00:00:00Z');
  return prices.map((price, idx) => {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + idx * 7);
    return {
      date: d.toISOString().slice(0, 10),
      modalPricePerQuintal: price,
      arrivalsQuintals: arrivals?.[idx] ?? 1000,
    };
  });
}

describe('analytics statistics and cropConfig', () => {
  it('computes 4-week and 12-week moving averages and handles short/empty series', () => {
    expect(movingAverage([], 4)).toEqual([]);
    expect(movingAverage([100], 4)).toEqual([]);
    expect(movingAverage([100, 200, 300, 400], 0)).toEqual([]);
    expect(movingAverage([100, 200, 300, 400, 500], 4)).toEqual([250, 350]);

    const twelveWeeks = Array.from({ length: 13 }, (_, i) => (i + 1) * 100);
    expect(movingAverage(twelveWeeks, 12)).toEqual([650, 750]);

    expect(latestMovingAverage([], 4)).toBeNull();
    expect(latestMovingAverage([500], 4)).toBe(500);
    expect(latestMovingAverage([100, 200, 300, 400, 500], 4)).toBe(350);
  });

  it('fits linearTrend for empty, single, constant, and trending series', () => {
    expect(linearTrend([])).toEqual({ slope: 0, intercept: 0, rSquared: 0 });
    expect(linearTrend([2200])).toEqual({ slope: 0, intercept: 2200, rSquared: 0 });
    expect(linearTrend([2000, 2000, 2000, 2000])).toEqual({
      slope: 0,
      intercept: 2000,
      rSquared: 0,
    });

    const rising = linearTrend([1000, 1100, 1200, 1300, 1400]);
    expect(rising.slope).toBe(100);
    expect(rising.intercept).toBe(1000);
    expect(rising.rSquared).toBe(1);
  });

  it('computes seasonalityIndex and handles empty or unmatched weeks', () => {
    expect(seasonalityIndex([], 10)).toBe(1);
    const series: PriceSeriesPoint[] = [
      { date: '2024-01-01', modalPricePerQuintal: 1000, arrivalsQuintals: 100 },
      { date: '2025-01-01', modalPricePerQuintal: 1400, arrivalsQuintals: 100 },
      { date: '2025-06-15', modalPricePerQuintal: 2400, arrivalsQuintals: 100 },
    ];
    expect(getWeekOfYear('invalid-date')).toBe(1);
    expect(seasonalityIndex(series, 1)).toBeCloseTo(0.75, 2);
    expect(seasonalityIndex(series, 45)).toBe(1);
  });

  it('computes volatility and flags price anomalies', () => {
    expect(volatility([])).toBe(0);
    expect(volatility([1000])).toBe(0);
    expect(volatility([1000, 1000, 1000])).toBe(0);
    expect(volatility([1000, 1100, 990, 1089])).toBeGreaterThan(5);

    expect(detectAnomalies(makeSeries([100, 100]))).toEqual([]);
    expect(detectAnomalies(makeSeries([100, 100, 100, 100]))).toEqual([]);

    const withSpike = makeSeries([
      1000, 1010, 995, 1005, 1000, 1010, 990, 1005, 1000, 1005, 1000, 3500,
    ]);
    const anomalies = detectAnomalies(withSpike, 2.5);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]?.direction).toBe('SPIKE');
    expect(anomalies[0]?.index).toBe(11);
  });

  it('evaluates arrivalPressure across high, low, normal, and empty inputs', () => {
    expect(arrivalPressure([]).pressure).toBe('NORMAL');
    const high = arrivalPressure([1000, 1000, 1000, 1000, 1400, 1500, 1450, 1550]);
    expect(high.pressure).toBe('HIGH');
    expect(high.priceBias).toBe('DOWNWARD');

    const low = arrivalPressure([1000, 1000, 1000, 1000, 600, 650, 700, 650]);
    expect(low.pressure).toBe('LOW');
    expect(low.priceBias).toBe('UPWARD');
  });

  it('assesses dataQuality for short, gappy, missing-weather, and strong series', () => {
    expect(dataQuality(makeSeries([100, 200, 300]), true)).toBe('LOW');
    const mediumSeries = makeSeries(Array.from({ length: 20 }, (_, i) => 1000 + i * 20));
    expect(dataQuality(mediumSeries, false)).toBe('LOW');
    expect(dataQuality(mediumSeries, true)).toBe('MEDIUM');

    const strongSeries = makeSeries(Array.from({ length: 56 }, (_, i) => 1500 + i * 15));
    expect(dataQuality(strongSeries, true)).toBe('HIGH');
  });

  it('normalizes crop/mandi aliases and computes non-negative road distances', () => {
    expect(normalizeCropId('प्याज़')).toBe('onion');
    expect(normalizeCropId('pyaaz')).toBe('onion');
    expect(normalizeCropId('unknown-crop')).toBeNull();
    expect(normalizeMandiId('Durg (Bhilai-Durg)')).toBe('durg');
    expect(normalizeMandiId('रायपुर')).toBe('raipur');
    expect(normalizeMandiId('nowhere')).toBeNull();

    expect(estimateRoadDistanceKm(MANDIS.durg.coordinates, MANDIS.durg.coordinates)).toBe(0);
    const durgToRaipur = estimateRoadDistanceKm(MANDIS.durg.coordinates, MANDIS.raipur.coordinates);
    expect(durgToRaipur).toBeGreaterThan(25);
    expect(durgToRaipur).toBeLessThan(65);
  });
});
