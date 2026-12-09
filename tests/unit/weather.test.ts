import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/server/logger.js';
import {
  InMemoryWeatherService,
  createOpenMeteoWeatherService,
} from '../../src/services/weather.js';

const silentLogger = createLogger({
  level: 'error',
  writeStdout: () => undefined,
  writeStderr: () => undefined,
});

function makeOpenMeteoResponse(): Response {
  return new Response(
    JSON.stringify({
      daily: {
        time: ['2026-12-09', '2026-12-10'],
        precipitation_sum: [0, 12.5],
        temperature_2m_max: [31, 32],
        temperature_2m_min: [18, 19],
        relative_humidity_2m_mean: [52, 60],
      },
    }),
    { status: 200 },
  );
}

describe('WeatherService (Open-Meteo and InMemory)', () => {
  it('fetches daily Open-Meteo weather fields and caches results within TTL', async () => {
    let nowMs = 1_000_000;
    const fetchMock = vi.fn(async () => makeOpenMeteoResponse());
    const service = createOpenMeteoWeatherService({
      fetchFn: fetchMock,
      logger: silentLogger,
      cacheTtlMs: 30 * 60 * 1000,
      maxCacheEntries: 2,
      nowFn: () => nowMs,
    });

    const first = await service.getForecast('durg');
    expect(first.weatherAvailable).toBe(true);
    expect(first.forecast).toHaveLength(2);
    expect(first.forecast[1]).toEqual({
      date: '2026-12-10',
      precipitationSumMm: 12.5,
      tempMaxC: 32,
      tempMinC: 19,
      humidityMeanPercent: 60,
    });

    const second = await service.getForecast('durg');
    expect(second.weatherAvailable).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await service.getForecast('raipur');
    await service.getForecast('bilaspur');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    nowMs += 31 * 60 * 1000;
    await service.getForecast('raipur');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('handles non-200 responses and malformed payloads with weatherAvailable: false', async () => {
    const serverErrorService = createOpenMeteoWeatherService({
      fetchFn: async () => new Response('Upstream error', { status: 503 }),
      logger: silentLogger,
    });
    expect(await serverErrorService.getForecast('durg')).toEqual({
      weatherAvailable: false,
      forecast: [],
    });

    const malformedService = createOpenMeteoWeatherService({
      fetchFn: async () => new Response(JSON.stringify({ daily: { time: [] } }), { status: 200 }),
      logger: silentLogger,
    });
    expect(await malformedService.getForecast('durg')).toEqual({
      weatherAvailable: false,
      forecast: [],
    });
  });

  it('handles timeouts and network errors without crashing', async () => {
    const hangingService = createOpenMeteoWeatherService({
      fetchFn: () => new Promise(() => undefined),
      logger: silentLogger,
      timeoutMs: 25,
    });
    expect(await hangingService.getForecast('durg')).toEqual({
      weatherAvailable: false,
      forecast: [],
    });

    const networkErrorService = createOpenMeteoWeatherService({
      fetchFn: async () => {
        throw new Error('ECONNREFUSED');
      },
      logger: silentLogger,
    });
    expect(await networkErrorService.getForecast('raipur')).toEqual({
      weatherAvailable: false,
      forecast: [],
    });
  });

  it('returns configured forecasts or fallback from InMemoryWeatherService', async () => {
    const memory = new InMemoryWeatherService({
      durg: {
        weatherAvailable: true,
        forecast: [
          {
            date: '2026-12-09',
            precipitationSumMm: 0,
            tempMaxC: 30,
            tempMinC: 18,
            humidityMeanPercent: 55,
          },
        ],
      },
    });
    expect((await memory.getForecast('durg')).weatherAvailable).toBe(true);
    expect(await memory.getForecast('raigarh')).toEqual({
      weatherAvailable: false,
      forecast: [],
    });
  });
});
