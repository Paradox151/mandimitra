import type {
  ArrivalPressureResult,
  DataQualityLevel,
  LinearTrendResult,
  PriceAnomaly,
  PriceSeriesPoint,
} from './types.js';

function extractPrices(series: readonly (PriceSeriesPoint | number)[]): number[] {
  return series.map((item) => (typeof item === 'number' ? item : item.modalPricePerQuintal));
}

function roundToTwo(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Computes rolling simple moving averages over the requested window (e.g., 4 or 12 weeks).
 */
export function movingAverage(
  series: readonly (PriceSeriesPoint | number)[],
  window: number,
): number[] {
  const prices = extractPrices(series);
  if (window <= 0 || !Number.isInteger(window) || prices.length < window) {
    return [];
  }
  const averages: number[] = [];
  let runningSum = 0;
  for (let i = 0; i < prices.length; i += 1) {
    runningSum += prices[i] ?? 0;
    if (i >= window) {
      runningSum -= prices[i - window] ?? 0;
    }
    if (i >= window - 1) {
      averages.push(roundToTwo(runningSum / window));
    }
  }
  return averages;
}

/**
 * Returns the latest moving average for a window, or null when series is empty.
 */
export function latestMovingAverage(
  series: readonly (PriceSeriesPoint | number)[],
  window: number,
): number | null {
  const prices = extractPrices(series);
  if (prices.length === 0 || window <= 0) {
    return null;
  }
  const slice = prices.slice(-Math.min(window, prices.length));
  const sum = slice.reduce((acc, value) => acc + value, 0);
  return roundToTwo(sum / slice.length);
}

/**
 * Fits an ordinary least squares linear trend across weekly prices, returning slope and R^2.
 */
export function linearTrend(series: readonly (PriceSeriesPoint | number)[]): LinearTrendResult {
  const prices = extractPrices(series);
  const n = prices.length;
  if (n === 0) {
    return { slope: 0, intercept: 0, rSquared: 0 };
  }
  if (n === 1) {
    return { slope: 0, intercept: roundToTwo(prices[0] ?? 0), rSquared: 0 };
  }
  const meanX = (n - 1) / 2;
  const meanY = prices.reduce((acc, y) => acc + y, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - meanX;
    const dy = (prices[i] ?? 0) - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const slope = denX === 0 ? 0 : num / denX;
  const intercept = meanY - slope * meanX;
  const rSquared = denY === 0 || denX === 0 ? 0 : (num * num) / (denX * denY);
  return {
    slope: roundToTwo(slope),
    intercept: roundToTwo(intercept),
    rSquared: roundToTwo(Math.min(1, Math.max(0, rSquared))),
  };
}

/**
 * Computes ISO-like week of year (1..53) from an ISO date string (YYYY-MM-DD).
 */
export function getWeekOfYear(dateStr: string): number {
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return 1;
  }
  const startOfYear = new Date(Date.UTC(parsed.getUTCFullYear(), 0, 1));
  const dayOfYear = Math.floor((parsed.getTime() - startOfYear.getTime()) / 86_400_000) + 1;
  return Math.min(53, Math.max(1, Math.ceil(dayOfYear / 7)));
}

/**
 * Computes the seasonality index (week average / overall average) for a target week of year.
 */
export function seasonalityIndex(series: readonly PriceSeriesPoint[], weekOfYear: number): number {
  if (series.length === 0) {
    return 1;
  }
  const overallAvg =
    series.reduce((acc, item) => acc + item.modalPricePerQuintal, 0) / series.length;
  if (overallAvg <= 0) {
    return 1;
  }
  const weekPoints = series.filter((item) => getWeekOfYear(item.date) === weekOfYear);
  if (weekPoints.length === 0) {
    return 1;
  }
  const weekAvg =
    weekPoints.reduce((acc, item) => acc + item.modalPricePerQuintal, 0) / weekPoints.length;
  return roundToTwo(weekAvg / overallAvg);
}

/**
 * Computes the standard deviation of weekly percentage returns.
 */
export function volatility(series: readonly (PriceSeriesPoint | number)[]): number {
  const prices = extractPrices(series);
  if (prices.length < 2) {
    return 0;
  }
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i += 1) {
    const prev = prices[i - 1] ?? 0;
    const curr = prices[i] ?? 0;
    if (prev > 0) {
      returns.push(((curr - prev) / prev) * 100);
    }
  }
  if (returns.length < 2) {
    return 0;
  }
  const mean = returns.reduce((acc, r) => acc + r, 0) / returns.length;
  const variance = returns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / returns.length;
  return roundToTwo(Math.sqrt(variance));
}

/**
 * Detects anomalous price spikes or drops exceeding the z-score threshold.
 */
export function detectAnomalies(
  series: readonly PriceSeriesPoint[],
  zThreshold = 2.5,
): PriceAnomaly[] {
  if (series.length < 3) {
    return [];
  }
  const prices = extractPrices(series);
  const mean = prices.reduce((acc, p) => acc + p, 0) / prices.length;
  const variance = prices.reduce((acc, p) => acc + (p - mean) ** 2, 0) / prices.length;
  const stdDev = Math.sqrt(variance);
  if (stdDev === 0) {
    return [];
  }
  const anomalies: PriceAnomaly[] = [];
  for (let i = 0; i < series.length; i += 1) {
    const point = series[i];
    if (!point) {
      continue;
    }
    const zScore = (point.modalPricePerQuintal - mean) / stdDev;
    if (Math.abs(zScore) >= zThreshold) {
      anomalies.push({
        index: i,
        date: point.date,
        price: point.modalPricePerQuintal,
        zScore: roundToTwo(zScore),
        direction: zScore >= 0 ? 'SPIKE' : 'DROP',
      });
    }
  }
  return anomalies;
}

/**
 * Evaluates recent 4-week market arrivals against historical baseline arrivals.
 */
export function arrivalPressure(arrivals: readonly number[]): ArrivalPressureResult {
  if (arrivals.length === 0) {
    return {
      ratio: 1,
      recentAverage: 0,
      baselineAverage: 0,
      pressure: 'NORMAL',
      priceBias: 'NEUTRAL',
    };
  }
  const recentSlice = arrivals.slice(-4);
  const recentAverage = recentSlice.reduce((acc, v) => acc + v, 0) / recentSlice.length;
  const baselineSlice = arrivals.length > 4 ? arrivals.slice(0, -4) : arrivals;
  const baselineAverage = baselineSlice.reduce((acc, v) => acc + v, 0) / baselineSlice.length;
  const ratio = baselineAverage > 0 ? recentAverage / baselineAverage : 1;

  let pressure: ArrivalPressureResult['pressure'] = 'NORMAL';
  let priceBias: ArrivalPressureResult['priceBias'] = 'NEUTRAL';
  if (ratio >= 1.15) {
    pressure = 'HIGH';
    priceBias = 'DOWNWARD';
  } else if (ratio <= 0.85) {
    pressure = 'LOW';
    priceBias = 'UPWARD';
  }

  return {
    ratio: roundToTwo(ratio),
    recentAverage: roundToTwo(recentAverage),
    baselineAverage: roundToTwo(baselineAverage),
    pressure,
    priceBias,
  };
}

function countLargeGaps(series: readonly PriceSeriesPoint[]): number {
  let gaps = 0;
  for (let i = 1; i < series.length; i += 1) {
    const prev = Date.parse(`${series[i - 1]?.date ?? ''}T00:00:00Z`);
    const curr = Date.parse(`${series[i]?.date ?? ''}T00:00:00Z`);
    if (!Number.isNaN(prev) && !Number.isNaN(curr) && (curr - prev) / 86_400_000 > 14) {
      gaps += 1;
    }
  }
  return gaps;
}

/**
 * Assesses overall data quality from series length, date continuity, R^2, and weather status.
 */
export function dataQuality(
  series: readonly PriceSeriesPoint[],
  weatherAvailable: boolean,
): DataQualityLevel {
  if (series.length < 12) {
    return 'LOW';
  }
  const gaps = countLargeGaps(series);
  const { rSquared } = linearTrend(series);
  if (gaps > 3 || (!weatherAvailable && series.length < 26)) {
    return 'LOW';
  }
  if (series.length >= 52 && gaps === 0 && weatherAvailable && rSquared >= 0.15) {
    return 'HIGH';
  }
  return 'MEDIUM';
}
