import type { CropId, MandiId, StorageCapability } from './cropConfig.js';

/**
 * Single historical price and arrivals observation.
 */
export interface PriceSeriesPoint {
  date: string;
  modalPricePerQuintal: number;
  arrivalsQuintals: number;
}

/**
 * Daily weather forecast input required by the risk engine.
 */
export interface DailyWeatherPoint {
  date: string;
  precipitationSumMm: number;
  tempMaxC: number;
  tempMinC: number;
  humidityMeanPercent: number;
}

/**
 * Result of linear regression over weekly prices.
 */
export interface LinearTrendResult {
  slope: number;
  intercept: number;
  rSquared: number;
}

/**
 * Flagged price anomaly in a historical series.
 */
export interface PriceAnomaly {
  index: number;
  date: string;
  price: number;
  zScore: number;
  direction: 'SPIKE' | 'DROP';
}

/**
 * Arrivals pressure assessment comparing recent arrivals against historical baseline.
 */
export interface ArrivalPressureResult {
  ratio: number;
  recentAverage: number;
  baselineAverage: number;
  pressure: 'HIGH' | 'NORMAL' | 'LOW';
  priceBias: 'DOWNWARD' | 'NEUTRAL' | 'UPWARD';
}

/**
 * Weather risk category identifiers.
 */
export type WeatherRiskFlag =
  | 'HEAVY_RAIN_SUPPLY_RISK'
  | 'RAIN_STORAGE_SPOILAGE'
  | 'HEAT_WAVE_SPOILAGE'
  | 'HIGH_HUMIDITY_FUNGAL';

/**
 * Weather risk score and triggered agronomic flags.
 */
export interface WeatherRiskResult {
  score: number;
  flags: WeatherRiskFlag[];
  heavyRainDays: number;
  heatWaveDays: number;
  highHumidityDays: number;
  supplyDisruption: boolean;
  spoilageAlert: boolean;
}

/**
 * Single daily forecast point with uncertainty band.
 */
export interface ForecastPoint {
  day: number;
  date: string;
  predictedPrice: number;
  lowPrice: number;
  highPrice: number;
}

/**
 * Inputs to the holding economics calculator.
 */
export interface HoldEconomicsInput {
  currentPrice: number;
  forecast: readonly ForecastPoint[];
  holdDays: number;
  quantity: number;
  storageCostPerQuintalPerDay: number;
  spoilageRatePercentPerDay: number;
}

/**
 * Rupee breakdown of holding vs selling immediately.
 */
export interface HoldEconomicsResult {
  holdDays: number;
  projectedPricePerQuintal: number;
  grossPriceGainPerQuintal: number;
  grossGainInr: number;
  storageCostInr: number;
  spoilageLossInr: number;
  netGainInr: number;
  netGainPerQuintal: number;
}

/**
 * Current price entry for a mandi used in cross-mandi comparison.
 */
export interface MandiPriceInput {
  mandi: MandiId;
  pricePerQuintal: number;
  arrivalsQuintals?: number;
  latestDate?: string;
}

/**
 * Ranked mandi comparison entry after subtracting estimated transport cost.
 */
export interface MandiComparisonEntry {
  mandi: MandiId;
  pricePerQuintal: number;
  distanceKm: number;
  transportCostPerQuintal: number;
  netPricePerQuintal: number;
  arrivalsQuintals?: number;
  latestDate?: string;
}

/**
 * Overall data quality rating.
 */
export type DataQualityLevel = 'LOW' | 'MEDIUM' | 'HIGH';

/**
 * Supported decision verdict values.
 */
export type Verdict = 'SELL_NOW' | 'HOLD' | 'SELL_PARTIALLY';

/**
 * Confidence level buckets.
 */
export type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';

/**
 * Risk types matching the Gemini structured advice contract.
 */
export type AdviceRiskType =
  'WEATHER' | 'PRICE_VOLATILITY' | 'STORAGE' | 'SPOILAGE' | 'MARKET_ARRIVALS' | 'DATA_QUALITY';

/**
 * Individual risk item in the advice response.
 */
export interface AdviceRiskItem {
  type: AdviceRiskType;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  message: string;
}

/**
 * Structured advice contract shared between Gemini output and the deterministic fallback.
 */
export interface AdviceOutput {
  verdict: Verdict;
  hold_days: number;
  sell_fraction_now: number;
  confidence: ConfidenceLevel;
  confidence_score: number;
  expected_price_range_per_quintal: {
    low: number;
    high: number;
  };
  expected_net_gain_inr: number;
  reasoning: string[];
  risks: AdviceRiskItem[];
  best_selling_window: {
    start_in_days: number;
    end_in_days: number;
  };
  summary_one_line: string;
  voice_script: string;
}

/**
 * Validated farmer request inputs entering the analytics pipeline.
 */
export interface AdviceRequestInputs {
  crop: CropId;
  mandi: MandiId;
  quantityQuintals: number;
  storage: StorageCapability;
  language: 'hi' | 'en';
}

/**
 * Signals bundle passed to Gemini and the deterministic fallback (numbers and flags only).
 */
export interface AnalyticsSignals {
  crop: CropId;
  mandi: MandiId;
  currentPricePerQuintal: number;
  movingAvg4Week: number | null;
  movingAvg12Week: number | null;
  trendSlopePerWeek: number;
  trendRSquared: number;
  seasonalityIndex: number;
  volatilityPercent: number;
  anomalyCount: number;
  arrivalPressure: ArrivalPressureResult;
  weatherAvailable: boolean;
  weatherRisk: WeatherRiskResult;
  dataQuality: DataQualityLevel;
  forecast: ForecastPoint[];
  recommendedHold: HoldEconomicsResult;
  bestUnconstrainedHold: HoldEconomicsResult;
  storageMaxDays: number;
  mandiComparison: MandiComparisonEntry[];
}
