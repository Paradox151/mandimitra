import { CROPS, type CropId } from './cropConfig.js';
import { getWeekOfYear, linearTrend, seasonalityIndex } from './statistics.js';
import type {
  ArrivalPressureResult,
  ForecastPoint,
  PriceSeriesPoint,
  WeatherRiskResult,
} from './types.js';

/**
 * Minimal signal inputs needed by forecastPrices.
 */
export interface ForecastSignalsInput {
  crop: CropId;
  arrivalPressure: ArrivalPressureResult;
  weatherRisk: WeatherRiskResult;
  volatilityPercent: number;
}

function addDaysIso(baseDateStr: string, days: number): string {
  const parsed = new Date(`${baseDateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return `day-${days}`;
  }
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function computeSupplyMultiplier(
  crop: CropId,
  arrivalPressure: ArrivalPressureResult,
  weatherRisk: WeatherRiskResult,
): number {
  let adjustment = 0;
  if (arrivalPressure.pressure === 'LOW') {
    adjustment += 0.025;
  } else if (arrivalPressure.pressure === 'HIGH') {
    adjustment -= 0.025;
  }
  if (weatherRisk.supplyDisruption) {
    adjustment += CROPS[crop].weatherShockMultiplier;
  }
  return 1 + Math.max(-0.08, Math.min(0.08, adjustment));
}

function createDayPoint(params: {
  series: readonly PriceSeriesPoint[];
  latestPoint: PriceSeriesPoint;
  day: number;
  horizonDays: number;
  dailyTrendSlope: number;
  currentSeason: number;
  supplyMultiplier: number;
  weeklyVolFraction: number;
}): ForecastPoint {
  const { series, latestPoint, day, horizonDays, dailyTrendSlope, currentSeason } = params;
  const targetDate = addDaysIso(latestPoint.date, day);
  const targetWeek = getWeekOfYear(targetDate);
  const hasTargetWeekData =
    series.length >= 52 && series.some((point) => getWeekOfYear(point.date) === targetWeek);
  const targetSeason = hasTargetWeekData ? seasonalityIndex(series, targetWeek) : currentSeason;
  const seasonalFactor = hasTargetWeekData && currentSeason > 0 ? targetSeason / currentSeason : 1;
  const boundedSeasonal = Math.max(0.85, Math.min(1.15, seasonalFactor));
  const progress = day / Math.max(1, horizonDays);
  const dynamicMultiplier = 1 + (params.supplyMultiplier - 1) * progress;
  const raw =
    (latestPoint.modalPricePerQuintal + dailyTrendSlope * day) *
    (1 + (boundedSeasonal - 1) * progress) *
    dynamicMultiplier;
  const predictedPrice = Math.max(1, Math.round(raw));
  const band = Math.round(predictedPrice * params.weeklyVolFraction * Math.sqrt(day / 7) * 1.25);
  return {
    day,
    date: targetDate,
    predictedPrice,
    lowPrice: Math.max(1, predictedPrice - band),
    highPrice: predictedPrice + band,
  };
}

/**
 * Generates an explainable daily price forecast combining trend, seasonality, arrivals, and weather shocks.
 */
export function forecastPrices(
  series: readonly PriceSeriesPoint[],
  signals: ForecastSignalsInput,
  horizonDays = 14,
): ForecastPoint[] {
  const latestPoint = series[series.length - 1];
  if (!latestPoint || horizonDays <= 0) {
    return [];
  }
  const { slope } = linearTrend(series.slice(-26));
  const dailyTrendSlope = slope / 7;
  const currentSeason = seasonalityIndex(series, getWeekOfYear(latestPoint.date));
  const supplyMultiplier = computeSupplyMultiplier(
    signals.crop,
    signals.arrivalPressure,
    signals.weatherRisk,
  );
  const weeklyVolFraction = Math.max(0.015, signals.volatilityPercent / 100);
  const points: ForecastPoint[] = [];

  for (let day = 1; day <= horizonDays; day += 1) {
    points.push(
      createDayPoint({
        series,
        latestPoint,
        day,
        horizonDays,
        dailyTrendSlope,
        currentSeason,
        supplyMultiplier,
        weeklyVolFraction,
      }),
    );
  }
  return points;
}
