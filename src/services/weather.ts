import { MANDIS, type MandiId } from '../analytics/cropConfig.js';
import type { DailyWeatherPoint } from '../analytics/types.js';
import type { Logger } from '../server/logger.js';

/**
 * Result returned by WeatherService implementations.
 */
export interface WeatherForecastResult {
  weatherAvailable: boolean;
  forecast: DailyWeatherPoint[];
}

/**
 * Weather forecast service contract.
 */
export interface WeatherService {
  getForecast(mandi: MandiId): Promise<WeatherForecastResult>;
}

/**
 * Options for configuring the Open-Meteo weather service and LRU cache.
 */
export interface OpenMeteoWeatherOptions {
  fetchFn?: typeof fetch;
  logger?: Logger;
  timeoutMs?: number;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  nowFn?: () => number;
}

interface CacheEntry {
  expiresAt: number;
  value: DailyWeatherPoint[];
}

interface OpenMeteoDailyPayload {
  time?: unknown;
  precipitation_sum?: unknown;
  temperature_2m_max?: unknown;
  temperature_2m_min?: unknown;
  relative_humidity_2m_mean?: unknown;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_CACHE_TTL_MS = 30 * 60 * 1000;
const DEFAULT_MAX_CACHE_ENTRIES = 50;

function toWeatherPoint(
  date: unknown,
  precip: unknown,
  tempMax: unknown,
  tempMin: unknown,
  humidity: unknown,
): DailyWeatherPoint | null {
  const p = Number(precip);
  const tMax = Number(tempMax);
  const tMin = Number(tempMin);
  const hum = Number(humidity);
  if (
    typeof date !== 'string' ||
    !Number.isFinite(p) ||
    !Number.isFinite(tMax) ||
    !Number.isFinite(tMin) ||
    !Number.isFinite(hum)
  ) {
    return null;
  }
  return { date, precipitationSumMm: p, tempMaxC: tMax, tempMinC: tMin, humidityMeanPercent: hum };
}

function parseDailyArray(raw: unknown): DailyWeatherPoint[] | null {
  if (raw === null || typeof raw !== 'object' || !('daily' in raw)) {
    return null;
  }
  const daily = (raw as { daily?: OpenMeteoDailyPayload }).daily;
  if (!daily || !Array.isArray(daily.time)) {
    return null;
  }
  const precip = Array.isArray(daily.precipitation_sum) ? daily.precipitation_sum : [];
  const tempMax = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
  const tempMin = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
  const humidity = Array.isArray(daily.relative_humidity_2m_mean)
    ? daily.relative_humidity_2m_mean
    : [];

  const points: DailyWeatherPoint[] = [];
  for (let i = 0; i < daily.time.length; i += 1) {
    const point = toWeatherPoint(daily.time[i], precip[i], tempMax[i], tempMin[i], humidity[i]);
    if (point) {
      points.push(point);
    }
  }
  return points.length > 0 ? points : null;
}

function getFromLruCache(
  cache: Map<MandiId, CacheEntry>,
  key: MandiId,
  nowMs: number,
): DailyWeatherPoint[] | null {
  const entry = cache.get(key);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt <= nowMs) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

function setInLruCache(
  cache: Map<MandiId, CacheEntry>,
  key: MandiId,
  value: DailyWeatherPoint[],
  expiresAt: number,
  maxEntries: number,
): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, { expiresAt, value });
}

function buildOpenMeteoUrl(mandi: MandiId): string {
  const { lat, lon } = MANDIS[mandi].coordinates;
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(lat));
  url.searchParams.set('longitude', String(lon));
  url.searchParams.set(
    'daily',
    'precipitation_sum,temperature_2m_max,temperature_2m_min,relative_humidity_2m_mean',
  );
  url.searchParams.set('forecast_days', '14');
  url.searchParams.set('timezone', 'Asia/Kolkata');
  return url.toString();
}

async function fetchRemoteForecast(params: {
  mandi: MandiId;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  logger?: Logger;
}): Promise<DailyWeatherPoint[] | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`Weather API timed out after ${params.timeoutMs}ms`));
    }, params.timeoutMs);
  });
  try {
    const response = await Promise.race([
      params.fetchImpl(buildOpenMeteoUrl(params.mandi), { signal: controller.signal }),
      timeoutPromise,
    ]);
    if (!response.ok) {
      params.logger?.warn('weather_fetch_non_ok', {
        mandi: params.mandi,
        status: response.status,
      });
      return null;
    }
    const rawJson = (await response.json()) as unknown;
    const parsed = parseDailyArray(rawJson);
    if (!parsed) {
      params.logger?.warn('weather_payload_invalid', { mandi: params.mandi });
    }
    return parsed;
  } catch (err) {
    params.logger?.warn('weather_fetch_error', {
      mandi: params.mandi,
      reason: err instanceof Error ? err.message : 'unknown_error',
    });
    return null;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Creates an Open-Meteo WeatherService with 10s AbortController timeout, LRU cache, and safe fallback.
 */
export function createOpenMeteoWeatherService(
  options: OpenMeteoWeatherOptions = {},
): WeatherService {
  const fetchImpl = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const maxCacheEntries = options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
  const nowFn = options.nowFn ?? (() => Date.now());
  const cache = new Map<MandiId, CacheEntry>();

  return {
    async getForecast(mandi): Promise<WeatherForecastResult> {
      const cached = getFromLruCache(cache, mandi, nowFn());
      if (cached) {
        return { weatherAvailable: true, forecast: [...cached] };
      }
      const parsed = await fetchRemoteForecast({
        mandi,
        fetchImpl,
        timeoutMs,
        ...(options.logger ? { logger: options.logger } : {}),
      });
      if (!parsed) {
        return { weatherAvailable: false, forecast: [] };
      }
      setInLruCache(cache, mandi, parsed, nowFn() + cacheTtlMs, maxCacheEntries);
      return { weatherAvailable: true, forecast: [...parsed] };
    },
  };
}

/**
 * In-memory WeatherService implementation for deterministic tests.
 */
export class InMemoryWeatherService implements WeatherService {
  private readonly forecasts: Partial<Record<MandiId, WeatherForecastResult>>;

  /**
   * Initializes in-memory weather responses per mandi.
   */
  public constructor(forecasts: Partial<Record<MandiId, WeatherForecastResult>> = {}) {
    this.forecasts = forecasts;
  }

  /**
   * Returns preconfigured forecast or weatherAvailable: false when absent.
   */
  public async getForecast(mandi: MandiId): Promise<WeatherForecastResult> {
    return this.forecasts[mandi] ?? { weatherAvailable: false, forecast: [] };
  }
}
