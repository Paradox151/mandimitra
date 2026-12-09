import {
  CROPS,
  MANDIS,
  STORAGE_MAX_DAYS,
  TRANSPORT_COST_PER_KM_PER_QUINTAL,
  estimateRoadDistanceKm,
  type MandiId,
} from './cropConfig.js';
import { bestHoldDay, compareMandis, holdEconomics } from './economics.js';
import { forecastPrices } from './forecast.js';
import {
  arrivalPressure,
  dataQuality,
  detectAnomalies,
  getWeekOfYear,
  latestMovingAverage,
  linearTrend,
  seasonalityIndex,
  volatility,
} from './statistics.js';
import type {
  AdviceRequestInputs,
  AnalyticsSignals,
  DailyWeatherPoint,
  ForecastPoint,
  HoldEconomicsResult,
  MandiComparisonEntry,
  MandiPriceInput,
  PriceSeriesPoint,
} from './types.js';
import { weatherRisk } from './weatherRisk.js';

export * from './cropConfig.js';
export * from './economics.js';
export * from './forecast.js';
export * from './rules.js';
export * from './statistics.js';
export * from './types.js';
export * from './weatherRisk.js';

function evaluateHoldOptions(params: {
  inputs: AdviceRequestInputs;
  currentPrice: number;
  forecast: readonly ForecastPoint[];
  horizon: number;
}): {
  recommendedHold: HoldEconomicsResult;
  bestUnconstrainedHold: HoldEconomicsResult;
  storageMaxDays: number;
} {
  const cropConfig = CROPS[params.inputs.crop];
  const maxCropDays = Math.min(params.horizon, cropConfig.maxRecommendedHoldDays);
  const storageMaxDays = STORAGE_MAX_DAYS[params.inputs.storage];
  const candidates = Array.from({ length: maxCropDays + 1 }, (_, day) =>
    holdEconomics({
      currentPrice: params.currentPrice,
      forecast: params.forecast,
      holdDays: day,
      quantity: params.inputs.quantityQuintals,
      storageCostPerQuintalPerDay: cropConfig.storageCostPerQuintalPerDay,
      spoilageRatePercentPerDay: cropConfig.spoilageRatePercentPerDay,
    }),
  );
  return {
    bestUnconstrainedHold: bestHoldDay(candidates),
    recommendedHold: bestHoldDay(candidates.filter((c) => c.holdDays <= storageMaxDays)),
    storageMaxDays,
  };
}

function buildMandiComparison(
  originMandi: MandiId,
  latestMandiPrices: readonly MandiPriceInput[],
): MandiComparisonEntry[] {
  const originCoords = MANDIS[originMandi].coordinates;
  const distances: Partial<Record<MandiId, number>> = {};
  for (const entry of latestMandiPrices) {
    distances[entry.mandi] = estimateRoadDistanceKm(originCoords, MANDIS[entry.mandi].coordinates);
  }
  return compareMandis(latestMandiPrices, distances, TRANSPORT_COST_PER_KM_PER_QUINTAL);
}

/**
 * Pure orchestrator computing all market, weather, holding, and mandi comparison signals.
 */
export function computeSignals(params: {
  series: readonly PriceSeriesPoint[];
  weatherForecast: readonly DailyWeatherPoint[];
  weatherAvailable: boolean;
  inputs: AdviceRequestInputs;
  latestMandiPrices: readonly MandiPriceInput[];
}): AnalyticsSignals {
  const { series, weatherForecast, weatherAvailable, inputs, latestMandiPrices } = params;
  const cropConfig = CROPS[inputs.crop];
  const latestPoint = series[series.length - 1];
  const currentPrice = latestPoint
    ? latestPoint.modalPricePerQuintal
    : cropConfig.basePricePerQuintal;
  const trend = linearTrend(series.slice(-26));
  const currentWeek = latestPoint ? getWeekOfYear(latestPoint.date) : 1;
  const vol = volatility(series);
  const arrivals = arrivalPressure(series.map((point) => point.arrivalsQuintals));
  const wRisk = weatherRisk(weatherForecast, inputs.crop);
  const horizon = Math.min(30, Math.max(14, cropConfig.maxRecommendedHoldDays));
  const forecast = forecastPrices(
    series,
    { crop: inputs.crop, arrivalPressure: arrivals, weatherRisk: wRisk, volatilityPercent: vol },
    horizon,
  );
  const holds = evaluateHoldOptions({ inputs, currentPrice, forecast, horizon });

  return {
    crop: inputs.crop,
    mandi: inputs.mandi,
    currentPricePerQuintal: Math.round(currentPrice),
    movingAvg4Week: latestMovingAverage(series, 4),
    movingAvg12Week: latestMovingAverage(series, 12),
    trendSlopePerWeek: trend.slope,
    trendRSquared: trend.rSquared,
    seasonalityIndex: seasonalityIndex(series, currentWeek),
    volatilityPercent: vol,
    anomalyCount: detectAnomalies(series).length,
    arrivalPressure: arrivals,
    weatherAvailable,
    weatherRisk: wRisk,
    dataQuality: dataQuality(series, weatherAvailable),
    forecast,
    ...holds,
    mandiComparison: buildMandiComparison(inputs.mandi, latestMandiPrices),
  };
}
