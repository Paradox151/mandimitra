import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';

const originalGeminiKey = vi.hoisted(() => {
  const prev = process.env['GEMINI_API_KEY'];
  process.env['GEMINI_API_KEY'] = '';
  return prev;
});

vi.mock('../../src/services/weather.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/weather.js')>();
  return {
    ...actual,
    createOpenMeteoWeatherService: () => new actual.InMemoryWeatherService(),
  };
});

import app from '../../src/index.js';

describe('Vercel Express entry point (src/index.ts)', () => {
  afterAll(() => {
    if (originalGeminiKey === undefined) {
      delete process.env['GEMINI_API_KEY'];
    } else {
      process.env['GEMINI_API_KEY'] = originalGeminiKey;
    }
  });

  it('exports a runnable Express handler function without starting a listener', () => {
    expect(typeof app).toBe('function');
  });

  it('serves GET /api/health and GET /api/meta', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toMatchObject({
      status: 'ok',
      service: 'mandimitra',
      aiProvider: 'gemini-api',
    });

    const metaRes = await request(app).get('/api/meta');
    expect(metaRes.status).toBe(200);
    expect(Array.isArray(metaRes.body.crops)).toBe(true);
    expect(Array.isArray(metaRes.body.mandis)).toBe(true);
    expect(metaRes.body.languages).toEqual(['hi', 'en']);
  });

  it('handles POST /api/intent and POST /api/advice without Gemini API credentials', async () => {
    const intentRes = await request(app).post('/api/intent').send({
      transcript: '15 quintals soybean in Raipur, I can store for one week.',
      language: 'en',
    });
    expect(intentRes.status).toBe(200);
    expect(intentRes.body).toMatchObject({
      understood: true,
      crop: 'soybean',
      mandi: 'raipur',
      quantity_quintals: 15,
      storage: 'UP_TO_1_WEEK',
      language: 'en',
    });

    const adviceRes = await request(app).post('/api/advice').send({
      crop: 'onion',
      mandi: 'durg',
      quantity_quintals: 20,
      storage: 'UP_TO_2_WEEKS',
      language: 'hi',
    });
    expect(adviceRes.status).toBe(200);
    expect(adviceRes.body.meta.source).toBe('rules-fallback');
    expect(adviceRes.body.meta.weatherAvailable).toBe(false);
    expect(['SELL_NOW', 'HOLD', 'SELL_PARTIALLY']).toContain(adviceRes.body.advice.verdict);
    expect(adviceRes.body.advice.reasoning.length).toBeGreaterThanOrEqual(3);
  });

  it('serves / and /about HTML referencing Vercel CDN static paths', async () => {
    const homeRes = await request(app).get('/');
    expect(homeRes.status).toBe(200);
    expect(homeRes.text).toContain('href="/styles.css"');
    expect(homeRes.text).toContain('src="/js/advisor.js"');
    expect(homeRes.text).toContain('href="/about"');

    const aboutRes = await request(app).get('/about');
    expect(aboutRes.status).toBe(200);
    expect(aboutRes.text).toContain('href="/styles.css"');
    expect(aboutRes.text).toContain('src="/js/about.js"');
  });

  it('has valid vercel.json configuration aligned with build and cleanUrls', () => {
    const vercelConfigPath = path.resolve(process.cwd(), 'vercel.json');
    const raw = fs.readFileSync(vercelConfigPath, 'utf8');
    const parsed = JSON.parse(raw) as {
      buildCommand?: string;
      cleanUrls?: boolean;
      functions?: Record<string, { includeFiles?: string }>;
    };

    expect(parsed.buildCommand).toBe('npm run build');
    expect(parsed.cleanUrls).toBe(true);
    expect(parsed.functions?.['src/index.ts']?.includeFiles).toBe('data/prices.csv');
  });
});
