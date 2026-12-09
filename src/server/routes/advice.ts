import { Router } from 'express';
import { z } from 'zod';
import type { AiClient, GeneratedAdvice } from '../../ai/client.js';
import {
  CROP_IDS,
  CROPS,
  MANDI_IDS,
  MANDIS,
  TRANSPORT_COST_PER_KM_PER_QUINTAL,
  type CropId,
  type MandiId,
} from '../../analytics/cropConfig.js';
import { holdEconomics } from '../../analytics/economics.js';
import { computeSignals } from '../../analytics/index.js';
import type {
  AdviceRequestInputs,
  AnalyticsSignals,
  HoldEconomicsResult,
} from '../../analytics/types.js';
import type { AdviceCache } from '../../services/adviceCache.js';
import type { HistoryRepository } from '../../services/history.js';
import type { PriceRepository } from '../../services/prices.js';
import type { WeatherService } from '../../services/weather.js';
import type { Logger } from '../logger.js';
import { getAuthUser } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { asyncHandler, parseBody } from '../middleware/validate.js';

const adviceRequestSchema = z.object({
  crop: z.enum(CROP_IDS as [CropId, ...CropId[]]),
  mandi: z.enum(MANDI_IDS as [MandiId, ...MandiId[]]),
  quantity_quintals: z.number().finite().min(1).max(1000),
  storage: z.enum(['NONE', 'UP_TO_1_WEEK', 'UP_TO_2_WEEKS', 'UP_TO_1_MONTH']),
  language: z.enum(['hi', 'en']).default('hi'),
});

/**
 * Structured response payload returned by POST /api/advice.
 */
export interface AdviceApiResponse {
  request: AdviceRequestInputs;
  advice: GeneratedAdvice;
  economics: {
    recommended: HoldEconomicsResult;
    bestUnconstrained: HoldEconomicsResult;
    assumptions: {
      storageCostPerQuintalPerDay: number;
      spoilageRatePercentPerDay: number;
      transportCostPerKmPerQuintal: number;
    };
  };
  data_summary: {
    currentPricePerQuintal: number;
    movingAvg4Week: number | null;
    movingAvg12Week: number | null;
    trendSlopePerWeek: number;
    trendRSquared: number;
    seasonalityIndex: number;
    volatilityPercent: number;
    anomalyCount: number;
    arrivalPressure: AnalyticsSignals['arrivalPressure'];
    weatherAvailable: boolean;
    weatherRisk: AnalyticsSignals['weatherRisk'];
    dataQuality: AnalyticsSignals['dataQuality'];
  };
  chart: {
    historical: Array<{ date: string; price: number }>;
    forecast: AnalyticsSignals['forecast'];
    recommendedSellDay: number;
  };
  mandi_comparison: Array<{
    mandi: MandiId;
    nameEn: string;
    nameHi: string;
    pricePerQuintal: number;
    distanceKm: number;
    transportCostPerQuintal: number;
    netPricePerQuintal: number;
    arrivalsQuintals?: number;
    latestDate?: string;
  }>;
  meta: {
    source: GeneratedAdvice['source'];
    cached: boolean;
    weatherAvailable: boolean;
    dataLabel: string;
    generatedAt: string;
    historySaved?: boolean;
    historyId?: string;
  };
}

function reconcileAdviceNumbers(
  advice: GeneratedAdvice,
  signals: AnalyticsSignals,
  inputs: AdviceRequestInputs,
): { advice: GeneratedAdvice; recommendedEconomics: HoldEconomicsResult } {
  const cropConfig = CROPS[inputs.crop];
  const recommendedEconomics = holdEconomics({
    currentPrice: signals.currentPricePerQuintal,
    forecast: signals.forecast,
    holdDays: advice.hold_days,
    quantity: inputs.quantityQuintals,
    storageCostPerQuintalPerDay: cropConfig.storageCostPerQuintalPerDay,
    spoilageRatePercentPerDay: cropConfig.spoilageRatePercentPerDay,
  });
  const targetForecast =
    advice.hold_days === 0
      ? undefined
      : (signals.forecast.find((point) => point.day === advice.hold_days) ??
        signals.forecast[signals.forecast.length - 1]);
  const expectedRange = targetForecast
    ? { low: targetForecast.lowPrice, high: targetForecast.highPrice }
    : { low: signals.currentPricePerQuintal, high: signals.currentPricePerQuintal };
  const expectedNetGain =
    advice.verdict === 'SELL_NOW'
      ? 0
      : advice.verdict === 'SELL_PARTIALLY'
        ? Math.round(recommendedEconomics.netGainInr * (1 - advice.sell_fraction_now))
        : recommendedEconomics.netGainInr;

  return {
    advice: {
      ...advice,
      expected_price_range_per_quintal: expectedRange,
      expected_net_gain_inr: expectedNetGain,
    },
    recommendedEconomics,
  };
}

function buildDataSummary(signals: AnalyticsSignals): AdviceApiResponse['data_summary'] {
  return {
    currentPricePerQuintal: signals.currentPricePerQuintal,
    movingAvg4Week: signals.movingAvg4Week,
    movingAvg12Week: signals.movingAvg12Week,
    trendSlopePerWeek: signals.trendSlopePerWeek,
    trendRSquared: signals.trendRSquared,
    seasonalityIndex: signals.seasonalityIndex,
    volatilityPercent: signals.volatilityPercent,
    anomalyCount: signals.anomalyCount,
    arrivalPressure: signals.arrivalPressure,
    weatherAvailable: signals.weatherAvailable,
    weatherRisk: signals.weatherRisk,
    dataQuality: signals.dataQuality,
  };
}

function buildAdviceResponse(params: {
  inputs: AdviceRequestInputs;
  signals: AnalyticsSignals;
  advice: GeneratedAdvice;
  recommendedEconomics: HoldEconomicsResult;
  historicalSeries: Array<{ date: string; modalPricePerQuintal: number }>;
  generatedAt: string;
}): AdviceApiResponse {
  const { inputs, signals, advice, recommendedEconomics, historicalSeries, generatedAt } = params;
  const cropConfig = CROPS[inputs.crop];
  return {
    request: inputs,
    advice,
    economics: {
      recommended: recommendedEconomics,
      bestUnconstrained: signals.bestUnconstrainedHold,
      assumptions: {
        storageCostPerQuintalPerDay: cropConfig.storageCostPerQuintalPerDay,
        spoilageRatePercentPerDay: cropConfig.spoilageRatePercentPerDay,
        transportCostPerKmPerQuintal: TRANSPORT_COST_PER_KM_PER_QUINTAL,
      },
    },
    data_summary: buildDataSummary(signals),
    chart: {
      historical: historicalSeries.slice(-12).map((p) => ({
        date: p.date,
        price: p.modalPricePerQuintal,
      })),
      forecast: signals.forecast.slice(0, 14),
      recommendedSellDay: advice.hold_days,
    },
    mandi_comparison: signals.mandiComparison.map((entry) => ({
      ...entry,
      nameEn: MANDIS[entry.mandi].nameEn,
      nameHi: MANDIS[entry.mandi].nameHi,
    })),
    meta: {
      source: advice.source,
      cached: false,
      weatherAvailable: signals.weatherAvailable,
      dataLabel: 'Sample data for demonstration',
      generatedAt,
    },
  };
}

/**
 * Dependencies required by the POST /api/advice router.
 */
export interface AdviceRouterDeps {
  priceRepo: PriceRepository;
  weatherService: WeatherService;
  aiClient: AiClient;
  adviceCache: AdviceCache<AdviceApiResponse>;
  historyRepo?: HistoryRepository | null;
  logger?: Logger;
  nowFn?: () => number;
}

async function tryPersistAdvice(params: {
  uid: string | undefined;
  payload: AdviceApiResponse;
  deps: AdviceRouterDeps;
}): Promise<{ historySaved: boolean; historyId?: string }> {
  const { uid, payload, deps } = params;
  if (!uid || !deps.historyRepo) {
    return { historySaved: false };
  }
  try {
    const saved = await deps.historyRepo.saveAdvice(uid, {
      crop: payload.request.crop,
      mandi: payload.request.mandi,
      quantityQuintals: payload.request.quantityQuintals,
      storage: payload.request.storage,
      language: payload.request.language,
      verdict: payload.advice.verdict,
      holdDays: payload.advice.hold_days,
      sellFractionNow: payload.advice.sell_fraction_now,
      expectedNetGainInr: payload.advice.expected_net_gain_inr,
      expectedPriceRangePerQuintal: payload.advice.expected_price_range_per_quintal,
      summaryOneLine: payload.advice.summary_one_line,
      reasoning: payload.advice.reasoning,
      dataQuality: payload.data_summary.dataQuality,
      weatherAvailable: payload.meta.weatherAvailable,
      source: payload.meta.source,
      dataLabel: payload.meta.dataLabel,
    });
    return { historySaved: true, historyId: saved.id };
  } catch (err) {
    deps.logger?.warn('history_autosave_failed', {
      uid,
      reason: err instanceof Error ? err.message : 'unknown_error',
    });
    return { historySaved: false };
  }
}

async function computeAndCacheAdvice(
  inputs: AdviceRequestInputs,
  cacheKey: string,
  deps: AdviceRouterDeps,
  nowMs: number,
): Promise<AdviceApiResponse> {
  const [series, latestMandiPrices, weather] = await Promise.all([
    deps.priceRepo.getSeries(inputs.crop, inputs.mandi),
    deps.priceRepo.getLatestPricesByCrop(inputs.crop),
    deps.weatherService.getForecast(inputs.mandi),
  ]);
  if (series.length === 0) {
    throw new AppError(404, 'DATA_NOT_FOUND', 'No price history found for crop and mandi');
  }
  const signals = computeSignals({
    series,
    weatherForecast: weather.forecast,
    weatherAvailable: weather.weatherAvailable,
    inputs,
    latestMandiPrices,
  });
  const rawAdvice = await deps.aiClient.generateAdvice(signals, inputs, inputs.language);
  const { advice, recommendedEconomics } = reconcileAdviceNumbers(rawAdvice, signals, inputs);
  const payload = buildAdviceResponse({
    inputs,
    signals,
    advice,
    recommendedEconomics,
    historicalSeries: series,
    generatedAt: new Date(nowMs).toISOString(),
  });
  deps.adviceCache.set(cacheKey, payload);
  return payload;
}

/**
 * Creates the POST /api/advice router orchestrating analytics, weather, AI, and caching.
 */
export function createAdviceRouter(deps: AdviceRouterDeps): Router {
  const router = Router();
  const nowFn = deps.nowFn ?? (() => Date.now());

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const parsed = parseBody(adviceRequestSchema, req.body);
      const inputs: AdviceRequestInputs = {
        crop: parsed.crop,
        mandi: parsed.mandi,
        quantityQuintals: parsed.quantity_quintals,
        storage: parsed.storage,
        language: parsed.language,
      };
      const authUser = getAuthUser(res);
      const cacheKey = deps.adviceCache.buildKey(inputs);
      const cached = deps.adviceCache.get(cacheKey);
      if (cached) {
        const persisted = await tryPersistAdvice({
          uid: authUser?.uid,
          payload: cached,
          deps,
        });
        res.status(200).json({
          ...cached,
          meta: {
            ...cached.meta,
            cached: true,
            ...(authUser ? { historySaved: persisted.historySaved } : {}),
            ...(persisted.historyId ? { historyId: persisted.historyId } : {}),
          },
        });
        return;
      }
      const responsePayload = await computeAndCacheAdvice(inputs, cacheKey, deps, nowFn());
      const persisted = await tryPersistAdvice({
        uid: authUser?.uid,
        payload: responsePayload,
        deps,
      });
      res.status(200).json({
        ...responsePayload,
        meta: {
          ...responsePayload.meta,
          ...(authUser ? { historySaved: persisted.historySaved } : {}),
          ...(persisted.historyId ? { historyId: persisted.historyId } : {}),
        },
      });
    }),
  );

  return router;
}
