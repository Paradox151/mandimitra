import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createAiClient, type GenAiModelRunner } from '../../src/ai/client.js';
import { createApp } from '../../src/server/app.js';
import { parseEnv } from '../../src/server/env.js';
import { createLogger } from '../../src/server/logger.js';
import type { AdviceApiResponse } from '../../src/server/routes/advice.js';
import { AdviceCache } from '../../src/services/adviceCache.js';
import { InMemoryPriceRepository, type PriceRecord } from '../../src/services/prices.js';
import { InMemoryWeatherService, type WeatherService } from '../../src/services/weather.js';

const silentLogger = createLogger({
  level: 'error',
  writeStdout: () => undefined,
  writeStderr: () => undefined,
});

function makeTestPriceRecords(): PriceRecord[] {
  const start = new Date('2026-08-24T00:00:00Z');
  const records: PriceRecord[] = [];
  for (let i = 0; i < 16; i += 1) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i * 7);
    const date = d.toISOString().slice(0, 10);
    records.push({
      date,
      mandi: 'durg',
      crop: 'onion',
      modalPricePerQuintal: 1000 + i * 250,
      arrivalsQuintals: i >= 12 ? 700 : 1200,
    });
    records.push({
      date,
      mandi: 'raipur',
      crop: 'onion',
      modalPricePerQuintal: 1050 + i * 250,
      arrivalsQuintals: 1400,
    });
  }
  return records;
}

const mildWeatherService = new InMemoryWeatherService({
  durg: {
    weatherAvailable: true,
    forecast: [
      {
        date: '2026-12-08',
        precipitationSumMm: 0,
        tempMaxC: 29,
        tempMinC: 17,
        humidityMeanPercent: 52,
      },
    ],
  },
});

const validAdviceBody = {
  crop: 'onion',
  mandi: 'durg',
  quantity_quintals: 20,
  storage: 'UP_TO_1_MONTH',
  language: 'en',
};

describe('POST /api/advice', () => {
  it('returns structured Gemini advice reconciled with deterministic engine calculations', async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      AI_PROVIDER: 'gemini-api',
      GEMINI_API_KEY: 'test-key-not-exposed',
    });
    const generateJson = vi.fn(async () =>
      JSON.stringify({
        verdict: 'HOLD',
        hold_days: 15,
        sell_fraction_now: 0,
        confidence: 'HIGH',
        confidence_score: 82,
        // Slightly drifted numbers within sanity tolerance should be pinned back to exact engine numbers
        expected_price_range_per_quintal: { low: 4600, high: 5800 },
        expected_net_gain_inr: 7900,
        reasoning: [
          'Durg onion price trend is moving higher.',
          'Arrivals are below historical average.',
          'Holding 15 days increases net rupee return.',
        ],
        risks: [],
        best_selling_window: { start_in_days: 14, end_in_days: 16 },
        summary_one_line: 'Hold onion 15 days for higher net gain.',
        voice_script:
          'Hold your onion for 15 days. You may gain rupees because prices are rising and arrivals are lower.',
      }),
    );
    const app = createApp({
      env,
      logger: silentLogger,
      priceRepo: new InMemoryPriceRepository(makeTestPriceRecords()),
      weatherService: mildWeatherService,
      aiClient: createAiClient({ env, logger: silentLogger, runner: { generateJson } }),
    });

    const res = await request(app).post('/api/advice').send(validAdviceBody);

    expect(res.status).toBe(200);
    expect(res.body.meta.source).toBe('gemini');
    expect(res.body.meta.cached).toBe(false);
    expect(res.body.meta.weatherAvailable).toBe(true);
    expect(res.body.advice.verdict).toBe('HOLD');
    expect(res.body.advice.reasoning.length).toBeGreaterThanOrEqual(3);
    expect(res.body.chart.historical).toHaveLength(12);
    expect(res.body.chart.forecast).toHaveLength(14);
    expect(res.body.mandi_comparison.length).toBe(2);
    // Exact engine reconciliation: AI cannot drift expected_net_gain_inr or price range from engine
    expect(res.body.advice.expected_net_gain_inr).toBe(res.body.economics.recommended.netGainInr);
    const day15 = res.body.economics.recommended;
    expect(day15.holdDays).toBe(15);
    expect(JSON.stringify(res.body)).not.toContain('test-key-not-exposed');
  });

  it('activates rules-fallback when Gemini fails or returns contradictory advice', async () => {
    const env = parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error', AI_PROVIDER: 'gemini-api' });
    const failingRunner: GenAiModelRunner = {
      generateJson: async () =>
        JSON.stringify({
          verdict: 'HOLD',
          hold_days: 0, // contradictory: HOLD with 0 days
          sell_fraction_now: 0,
          confidence: 'HIGH',
          confidence_score: 90,
          expected_price_range_per_quintal: { low: 9000, high: 9500 },
          expected_net_gain_inr: 50000,
          reasoning: ['a', 'b', 'c'],
          risks: [],
          best_selling_window: { start_in_days: 1, end_in_days: 2 },
          summary_one_line: 'Contradictory',
          voice_script: 'Hold zero days for huge profit.',
        }),
    };
    const app = createApp({
      env,
      logger: silentLogger,
      priceRepo: new InMemoryPriceRepository(makeTestPriceRecords()),
      weatherService: mildWeatherService,
      aiClient: createAiClient({
        env,
        logger: silentLogger,
        runner: failingRunner,
        maxRetries: 1,
      }),
    });

    const res = await request(app).post('/api/advice').send(validAdviceBody);

    expect(res.status).toBe(200);
    expect(res.body.meta.source).toBe('rules-fallback');
    expect(res.body.advice.source).toBe('rules-fallback');
    expect(res.body.advice.verdict).toBe('HOLD');
    expect(res.body.advice.hold_days).toBeGreaterThan(0);
    expect(res.body.advice.reasoning.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects invalid crop, mandi, quantity, storage, and language with 400', async () => {
    const app = createApp({
      env: parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' }),
      logger: silentLogger,
      priceRepo: new InMemoryPriceRepository(makeTestPriceRecords()),
      weatherService: mildWeatherService,
    });

    const invalidCases = [
      { ...validAdviceBody, crop: 'avocado' },
      { ...validAdviceBody, mandi: 'mumbai' },
      { ...validAdviceBody, quantity_quintals: 0 },
      { ...validAdviceBody, quantity_quintals: 1500 },
      { ...validAdviceBody, storage: 'FOREVER' },
      { ...validAdviceBody, language: 'fr' },
    ];

    for (const payload of invalidCases) {
      const res = await request(app).post('/api/advice').send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.stack).toBeUndefined();
    }
  });

  it('continues gracefully when weather is unavailable', async () => {
    const app = createApp({
      env: parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' }),
      logger: silentLogger,
      priceRepo: new InMemoryPriceRepository(makeTestPriceRecords()),
      weatherService: new InMemoryWeatherService(),
    });

    const res = await request(app).post('/api/advice').send(validAdviceBody);

    expect(res.status).toBe(200);
    expect(res.body.meta.weatherAvailable).toBe(false);
    expect(res.body.data_summary.weatherAvailable).toBe(false);
    expect(
      res.body.advice.risks.some((risk: { type: string }) => risk.type === 'DATA_QUALITY'),
    ).toBe(true);
  });

  it('caches identical requests for 10 minutes and recomputes after expiry', async () => {
    let nowMs = 1_700_000_000_000;
    const priceRepo = new InMemoryPriceRepository(makeTestPriceRecords());
    const getSeriesSpy = vi.spyOn(priceRepo, 'getSeries');
    const getForecastMock = vi.fn(async () => ({ weatherAvailable: false, forecast: [] }));
    const weatherService: WeatherService = { getForecast: getForecastMock };
    const adviceCache = new AdviceCache<AdviceApiResponse>({
      ttlMs: 10 * 60 * 1000,
      nowFn: () => nowMs,
    });

    const app = createApp({
      env: parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' }),
      logger: silentLogger,
      priceRepo,
      weatherService,
      adviceCache,
      nowFn: () => nowMs,
    });

    const first = await request(app).post('/api/advice').send(validAdviceBody);
    expect(first.status).toBe(200);
    expect(first.body.meta.cached).toBe(false);
    expect(getSeriesSpy).toHaveBeenCalledTimes(1);
    expect(getForecastMock).toHaveBeenCalledTimes(1);

    const second = await request(app).post('/api/advice').send(validAdviceBody);
    expect(second.status).toBe(200);
    expect(second.body.meta.cached).toBe(true);
    expect(getSeriesSpy).toHaveBeenCalledTimes(1);
    expect(getForecastMock).toHaveBeenCalledTimes(1);

    nowMs += 10 * 60 * 1000 + 1;
    const third = await request(app).post('/api/advice').send(validAdviceBody);
    expect(third.status).toBe(200);
    expect(third.body.meta.cached).toBe(false);
    expect(getSeriesSpy).toHaveBeenCalledTimes(2);
    expect(getForecastMock).toHaveBeenCalledTimes(2);
  });

  it('enforces 429 rate limit, 413 body limit, and masks internal errors without stack traces', async () => {
    const rateLimitedApp = createApp({
      env: parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' }),
      logger: silentLogger,
      priceRepo: new InMemoryPriceRepository(makeTestPriceRecords()),
      weatherService: mildWeatherService,
      aiRateLimitMax: 1,
    });
    expect((await request(rateLimitedApp).post('/api/advice').send(validAdviceBody)).status).toBe(
      200,
    );
    const limited = await request(rateLimitedApp).post('/api/advice').send(validAdviceBody);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');

    const oversized = await request(rateLimitedApp)
      .post('/api/advice')
      .send({ ...validAdviceBody, extra: 'x'.repeat(12 * 1024) });
    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe('PAYLOAD_TOO_LARGE');

    const crashingApp = createApp({
      env: parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' }),
      logger: silentLogger,
      priceRepo: {
        getSeries: async () => {
          throw new Error('secret database file path /internal/db.sqlite');
        },
        getLatestPricesByCrop: async () => [],
      },
      weatherService: mildWeatherService,
    });
    const errorRes = await request(crashingApp).post('/api/advice').send(validAdviceBody);
    expect(errorRes.status).toBe(500);
    expect(errorRes.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Something went wrong. Please try again.',
      },
    });
    expect(JSON.stringify(errorRes.body)).not.toContain('sqlite');
    expect(JSON.stringify(errorRes.body)).not.toContain('stack');

    const emptyRepoApp = createApp({
      env: parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' }),
      logger: silentLogger,
      priceRepo: new InMemoryPriceRepository([]),
      weatherService: mildWeatherService,
    });
    const missingData = await request(emptyRepoApp)
      .post('/api/advice')
      .send({ ...validAdviceBody, extraUnknownField: 'stripped' });
    expect(missingData.status).toBe(404);
    expect(missingData.body.error.code).toBe('DATA_NOT_FOUND');
  });
});
