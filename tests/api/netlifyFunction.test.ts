import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createAiClient } from '../../src/ai/client.js';
import { parseEnv } from '../../src/server/env.js';
import { createLogger } from '../../src/server/logger.js';
import { InMemoryAuthVerifier } from '../../src/services/firebase.js';
import { InMemoryHistoryRepository } from '../../src/services/history.js';
import { createCsvPriceRepository } from '../../src/services/prices.js';
import { InMemoryWeatherService } from '../../src/services/weather.js';
import { createNetlifyApiHandler, normalizeNetlifyApiPath } from '../../netlify/functions/api.js';

const silentLogger = createLogger({
  level: 'error',
  writeStdout: () => undefined,
  writeStderr: () => undefined,
});

describe('Netlify Express serverless function & netlify.toml', () => {
  afterAll(() => {
    vi.restoreAllMocks();
  });

  it('normalizes rewritten Netlify paths without duplicating or dropping /api', () => {
    expect(normalizeNetlifyApiPath('/.netlify/functions/api/health')).toBe('/api/health');
    expect(normalizeNetlifyApiPath('/.netlify/functions/api/advice')).toBe('/api/advice');
    expect(normalizeNetlifyApiPath('/.netlify/functions/api/api/meta')).toBe('/api/meta');
    expect(normalizeNetlifyApiPath('/api/intent')).toBe('/api/intent');
    expect(normalizeNetlifyApiPath('/health')).toBe('/api/health');
    expect(
      normalizeNetlifyApiPath('/.netlify/functions/api', 'https://mandimitra.netlify.app/api/meta'),
    ).toBe('/api/meta');
  });

  it('serves all /api routes via serverless-http using real data/prices.csv and fallback', async () => {
    const env = parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error', GEMINI_API_KEY: '' });
    const priceRepo = await createCsvPriceRepository({ logger: silentLogger });
    const handler = createNetlifyApiHandler({
      env,
      logger: silentLogger,
      priceRepo,
      weatherService: new InMemoryWeatherService(),
      aiClient: createAiClient({ env, logger: silentLogger }),
      authVerifier: new InMemoryAuthVerifier({
        'valid-token': { uid: 'u1', name: 'Ramesh', isAnonymous: false },
      }),
      historyRepo: new InMemoryHistoryRepository(),
    });

    const healthRes = await handler({
      path: '/.netlify/functions/api/health',
      httpMethod: 'GET',
      headers: {},
    });
    expect(healthRes.statusCode).toBe(200);
    expect(JSON.parse(healthRes.body)).toMatchObject({ status: 'ok', service: 'mandimitra' });

    const configRes = await handler({
      path: '/.netlify/functions/api/config',
      httpMethod: 'GET',
      headers: {},
    });
    expect(configRes.statusCode).toBe(200);
    expect(JSON.parse(configRes.body)).toEqual({ firebaseConfigured: false, firebase: null });

    const metaRes = await handler({
      path: '/.netlify/functions/api/meta',
      httpMethod: 'GET',
      headers: {},
    });
    expect(metaRes.statusCode).toBe(200);
    expect(JSON.parse(metaRes.body).crops.length).toBeGreaterThanOrEqual(8);

    const intentRes = await handler({
      path: '/.netlify/functions/api/intent',
      httpMethod: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ transcript: '20 quintal onion in Durg', language: 'en' }),
    });
    expect(intentRes.statusCode).toBe(200);
    expect(JSON.parse(intentRes.body)).toMatchObject({
      understood: true,
      crop: 'onion',
      mandi: 'durg',
      quantity_quintals: 20,
    });

    const adviceRes = await handler({
      path: '/.netlify/functions/api/advice',
      httpMethod: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        crop: 'onion',
        mandi: 'durg',
        quantity_quintals: 20,
        storage: 'UP_TO_2_WEEKS',
        language: 'hi',
      }),
    });
    expect(adviceRes.statusCode).toBe(200);
    const adviceBody = JSON.parse(adviceRes.body) as {
      advice: { verdict: string; reasoning: string[] };
      meta: { source: string; weatherAvailable: boolean };
      mandi_comparison: Array<{ mandi: string; netPricePerQuintal: number }>;
    };
    expect(adviceBody.meta.source).toBe('rules-fallback');
    expect(adviceBody.meta.weatherAvailable).toBe(false);
    expect(adviceBody.advice.reasoning.length).toBeGreaterThanOrEqual(3);
    expect(adviceBody.mandi_comparison.length).toBeGreaterThanOrEqual(5);

    const historyUnauth = await handler({
      path: '/.netlify/functions/api/history',
      httpMethod: 'GET',
      headers: {},
    });
    expect(historyUnauth.statusCode).toBe(401);

    const profileAuth = await handler({
      path: '/.netlify/functions/api/profile',
      httpMethod: 'GET',
      headers: { authorization: 'Bearer valid-token' },
    });
    expect(profileAuth.statusCode).toBe(200);
    expect(JSON.parse(profileAuth.body).profile.uid).toBe('u1');

    const unknownApi = await handler({
      path: '/.netlify/functions/api/unknown-route',
      httpMethod: 'GET',
      headers: {},
    });
    expect(unknownApi.statusCode).toBe(404);
    expect(JSON.parse(unknownApi.body)).toEqual({
      error: { code: 'NOT_FOUND', message: 'API route not found' },
    });
  });

  it('has complete netlify.toml configuration for build, publish, functions, node 22, and redirects', () => {
    const tomlPath = path.resolve(process.cwd(), 'netlify.toml');
    const content = fs.readFileSync(tomlPath, 'utf8');
    expect(content).toContain('command = "npm run build"');
    expect(content).toContain('publish = "public"');
    expect(content).toContain('functions = "netlify/functions"');
    expect(content).toContain('NODE_VERSION = "22"');
    expect(content).toContain('node_bundler = "esbuild"');
    expect(content).toContain('included_files = ["data/prices.csv"]');
    expect(content).toContain('from = "/api/*"');
    expect(content).toContain('to = "/.netlify/functions/api/:splat"');
    expect(content).toContain('from = "/about"');
    expect(content).toContain('to = "/about.html"');
    expect(content).toContain('from = "/history"');
    expect(content).toContain('to = "/history.html"');
  });
});
