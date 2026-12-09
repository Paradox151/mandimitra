import { CROPS, type CropId } from './cropConfig.js';
import type { DailyWeatherPoint, WeatherRiskFlag, WeatherRiskResult } from './types.js';

const HEAT_SENSITIVE_CROPS = new Set<CropId>(['tomato', 'onion', 'potato']);
const HUMIDITY_SENSITIVE_CROPS = new Set<CropId>([
  'onion',
  'wheat',
  'soybean',
  'paddy',
  'maize',
  'chana',
]);

function emptyWeatherRisk(): WeatherRiskResult {
  return {
    score: 0,
    flags: [],
    heavyRainDays: 0,
    heatWaveDays: 0,
    highHumidityDays: 0,
    supplyDisruption: false,
    spoilageAlert: false,
  };
}

function scoreWeatherHazards(
  forecast: readonly DailyWeatherPoint[],
  crop: CropId,
): {
  flags: WeatherRiskFlag[];
  score: number;
  heavyRainDays: number;
  heatWaveDays: number;
  highHumidityDays: number;
  supplyDisruption: boolean;
} {
  const heavyRainDays = forecast.filter((day) => day.precipitationSumMm > 20).length;
  const heatWaveDays = forecast.filter((day) => day.tempMaxC > 40).length;
  const highHumidityDays = forecast.filter((day) => day.humidityMeanPercent > 80).length;
  const flags: WeatherRiskFlag[] = [];
  let score = 0;

  const supplyDisruption = heavyRainDays >= 2;
  if (supplyDisruption) {
    flags.push('HEAVY_RAIN_SUPPLY_RISK', 'RAIN_STORAGE_SPOILAGE');
    score += 35 + Math.min(20, (heavyRainDays - 2) * 8);
  }
  if (heatWaveDays >= 1 && HEAT_SENSITIVE_CROPS.has(crop)) {
    flags.push('HEAT_WAVE_SPOILAGE');
    score += crop === 'tomato' ? 45 + Math.min(20, heatWaveDays * 10) : 25 + heatWaveDays * 8;
  }
  if (highHumidityDays >= 2 && HUMIDITY_SENSITIVE_CROPS.has(crop)) {
    flags.push('HIGH_HUMIDITY_FUNGAL');
    score += CROPS[crop].perishable ? 25 : 20;
  }
  return { flags, score, heavyRainDays, heatWaveDays, highHumidityDays, supplyDisruption };
}

/**
 * Evaluates agronomic spoilage and supply disruption risk from a multi-day weather forecast.
 */
export function weatherRisk(
  forecast: readonly DailyWeatherPoint[],
  crop: CropId,
): WeatherRiskResult {
  if (forecast.length === 0) {
    return emptyWeatherRisk();
  }
  const hazards = scoreWeatherHazards(forecast, crop);
  const clampedScore = Math.min(100, Math.max(0, Math.round(hazards.score)));
  const spoilageAlert =
    clampedScore >= 55 ||
    hazards.flags.includes('HEAT_WAVE_SPOILAGE') ||
    (CROPS[crop].perishable && hazards.flags.includes('RAIN_STORAGE_SPOILAGE'));

  return {
    score: clampedScore,
    flags: hazards.flags,
    heavyRainDays: hazards.heavyRainDays,
    heatWaveDays: hazards.heatWaveDays,
    highHumidityDays: hazards.highHumidityDays,
    supplyDisruption: hazards.supplyDisruption,
    spoilageAlert,
  };
}
