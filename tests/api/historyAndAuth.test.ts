import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createAiClient } from '../../src/ai/client.js';
import { createApp } from '../../src/server/app.js';
import { parseEnv } from '../../src/server/env.js';
import { createLogger } from '../../src/server/logger.js';
import { AppError } from '../../src/server/middleware/errorHandler.js';
import { InMemoryAuthVerifier } from '../../src/services/firebase.js';
import { InMemoryHistoryRepository, type HistoryRepository } from '../../src/services/history.js';
import { InMemoryPriceRepository, type PriceRecord } from '../../src/services/prices.js';
import { InMemoryWeatherService } from '../../src/services/weather.js';

const silentLogger = createLogger({
  level: 'error',
  writeStdout: () => undefined,
  writeStderr: () => undefined,
});

function makePriceRecords(): PriceRecord[] {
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
      modalPricePerQuintal: 1800 + i * 35,
      arrivalsQuintals: 900,
    });
    records.push({
      date,
      mandi: 'raipur',
      crop: 'onion',
      modalPricePerQuintal: 2100 + i * 35,
      arrivalsQuintals: 1450,
    });
  }
  return records;
}

function makeTestApp(
  options: {
    authVerifier?: InMemoryAuthVerifier | null;
    historyRepo?: HistoryRepository | null;
    withPublicWebConfig?: boolean;
  } = {},
): ReturnType<typeof createApp> {
  const env = parseEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
    AI_PROVIDER: 'gemini-api',
    GEMINI_API_KEY: '',
    FIREBASE_PROJECT_ID: 'mandimitra-test',
    FIREBASE_CLIENT_EMAIL: 'svc@mandimitra-test.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: 'super-secret-private-key-never-expose',
    ...(options.withPublicWebConfig
      ? {
          FIREBASE_WEB_API_KEY: 'public-web-api-key',
          FIREBASE_WEB_AUTH_DOMAIN: 'mandimitra-test.firebaseapp.com',
          FIREBASE_WEB_PROJECT_ID: 'mandimitra-test',
          FIREBASE_WEB_APP_ID: '1:123:web:abc',
        }
      : {}),
  });
  return createApp({
    env,
    logger: silentLogger,
    priceRepo: new InMemoryPriceRepository(makePriceRecords()),
    weatherService: new InMemoryWeatherService(),
    aiClient: createAiClient({ env, logger: silentLogger }),
    authVerifier:
      options.authVerifier !== undefined
        ? options.authVerifier
        : new InMemoryAuthVerifier({
            'token-farmer-a': {
              uid: 'uid-farmer-a',
              email: 'ramesh@example.com',
              name: 'Ramesh',
              isAnonymous: false,
            },
            'token-farmer-b': {
              uid: 'uid-farmer-b',
              isAnonymous: true,
            },
          }),
    historyRepo:
      options.historyRepo !== undefined ? options.historyRepo : new InMemoryHistoryRepository(),
  });
}

describe('Phase 7 Firebase Auth, History, Config, and Profile API', () => {
  it('serves GET /api/config safely without leaking Admin credentials', async () => {
    const unconfiguredApp = makeTestApp({ withPublicWebConfig: false });
    const unconfRes = await request(unconfiguredApp).get('/api/config');
    expect(unconfRes.status).toBe(200);
    expect(unconfRes.body).toEqual({ firebaseConfigured: false, firebase: null });

    const configuredApp = makeTestApp({ withPublicWebConfig: true });
    const confRes = await request(configuredApp).get('/api/config');
    expect(confRes.status).toBe(200);
    expect(confRes.body.firebaseConfigured).toBe(true);
    expect(confRes.body.firebase.projectId).toBe('mandimitra-test');
    const serialized = JSON.stringify(confRes.body);
    expect(serialized).not.toContain('super-secret-private-key-never-expose');
    expect(serialized).not.toContain('iam.gserviceaccount.com');
  });

  it('rejects unauthenticated and invalid-token requests with 401 on protected routes', async () => {
    const app = makeTestApp();
    expect((await request(app).get('/api/history')).status).toBe(401);
    expect((await request(app).delete('/api/history/adv_1')).status).toBe(401);
    expect((await request(app).get('/api/profile')).status).toBe(401);
    expect((await request(app).put('/api/profile').send({ language: 'en' })).status).toBe(401);

    const badTokenRes = await request(app)
      .get('/api/history')
      .set('Authorization', 'Bearer expired-or-bad-token');
    expect(badTokenRes.status).toBe(401);
    expect(badTokenRes.body.error.code).toBe('UNAUTHORIZED');

    const unconfiguredAuthApp = makeTestApp({ authVerifier: null, historyRepo: null });
    expect((await request(unconfiguredAuthApp).get('/api/history')).status).toBe(401);
    const missingAuthCfgRes = await request(unconfiguredAuthApp)
      .get('/api/history')
      .set('Authorization', 'Bearer token-farmer-a');
    expect(missingAuthCfgRes.status).toBe(503);
    expect(missingAuthCfgRes.body.error.code).toBe('AUTH_NOT_CONFIGURED');
  });

  it('enforces per-user isolation on advice history and supports delete', async () => {
    const app = makeTestApp();

    // POST /api/advice works WITHOUT authentication
    const anonAdvice = await request(app).post('/api/advice').send({
      crop: 'onion',
      mandi: 'durg',
      quantity_quintals: 20,
      storage: 'UP_TO_2_WEEKS',
      language: 'hi',
    });
    expect(anonAdvice.status).toBe(200);
    expect(anonAdvice.body.meta.historySaved).toBeUndefined();

    // Authenticated user A runs POST /api/advice -> auto-saved to history
    const authAdviceA = await request(app)
      .post('/api/advice')
      .set('Authorization', 'Bearer token-farmer-a')
      .send({
        crop: 'onion',
        mandi: 'durg',
        quantity_quintals: 25,
        storage: 'UP_TO_1_WEEK',
        language: 'en',
      });
    expect(authAdviceA.status).toBe(200);
    expect(authAdviceA.body.meta.historySaved).toBe(true);
    const savedId = String(authAdviceA.body.meta.historyId);
    expect(savedId).toBeTruthy();

    // User A sees their record
    const listA = await request(app)
      .get('/api/history')
      .set('Authorization', 'Bearer token-farmer-a');
    expect(listA.status).toBe(200);
    expect(listA.body.items).toHaveLength(1);
    expect(listA.body.items[0].quantityQuintals).toBe(25);
    expect(listA.body.items[0].mandi).toBe('durg');

    // User B cannot see or delete User A's record
    const listB = await request(app)
      .get('/api/history')
      .set('Authorization', 'Bearer token-farmer-b');
    expect(listB.status).toBe(200);
    expect(listB.body.items).toHaveLength(0);

    const deleteByB = await request(app)
      .delete(`/api/history/${savedId}`)
      .set('Authorization', 'Bearer token-farmer-b');
    expect(deleteByB.status).toBe(404);
    expect(deleteByB.body.error.code).toBe('HISTORY_NOT_FOUND');

    // User A deletes their own record
    const deleteByA = await request(app)
      .delete(`/api/history/${savedId}`)
      .set('Authorization', 'Bearer token-farmer-a');
    expect(deleteByA.status).toBe(200);
    expect(deleteByA.body).toEqual({ deleted: true, id: savedId });

    const listAfter = await request(app)
      .get('/api/history')
      .set('Authorization', 'Bearer token-farmer-a');
    expect(listAfter.body.items).toHaveLength(0);
  });

  it('supports GET/PUT /api/profile preferences scoped per user', async () => {
    const app = makeTestApp();

    const updateRes = await request(app)
      .put('/api/profile')
      .set('Authorization', 'Bearer token-farmer-a')
      .send({ language: 'en', homeMandi: 'raipur', crops: ['onion', 'soybean'] });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.profile).toMatchObject({
      uid: 'uid-farmer-a',
      language: 'en',
      homeMandi: 'raipur',
      crops: ['onion', 'soybean'],
    });

    const getRes = await request(app)
      .get('/api/profile')
      .set('Authorization', 'Bearer token-farmer-a');
    expect(getRes.status).toBe(200);
    expect(getRes.body.profile.homeMandi).toBe('raipur');

    // User B still has isolated default profile
    const getB = await request(app)
      .get('/api/profile')
      .set('Authorization', 'Bearer token-farmer-b');
    expect(getB.status).toBe(200);
    expect(getB.body.profile.homeMandi).toBeUndefined();
    expect(getB.body.profile.language).toBe('hi');
  });

  it('handles Firestore failures gracefully without crashing /api/advice or leaking stacks', async () => {
    const failingRepo: HistoryRepository = {
      saveAdvice: async () => {
        throw new AppError(503, 'HISTORY_UNAVAILABLE', 'Firestore temporarily down');
      },
      listAdvice: async () => {
        throw new AppError(503, 'HISTORY_UNAVAILABLE', 'Firestore temporarily down');
      },
      deleteAdvice: async () => {
        throw new AppError(503, 'HISTORY_UNAVAILABLE', 'Firestore temporarily down');
      },
      getProfile: async () => {
        throw new AppError(503, 'HISTORY_UNAVAILABLE', 'Firestore temporarily down');
      },
      updateProfile: async () => {
        throw new AppError(503, 'HISTORY_UNAVAILABLE', 'Firestore temporarily down');
      },
    };
    const app = makeTestApp({ historyRepo: failingRepo });

    // Protected route returns clean 503 JSON
    const historyErr = await request(app)
      .get('/api/history')
      .set('Authorization', 'Bearer token-farmer-a');
    expect(historyErr.status).toBe(503);
    expect(historyErr.body).toEqual({
      error: { code: 'HISTORY_UNAVAILABLE', message: 'Firestore temporarily down' },
    });

    // POST /api/advice still returns 200 even if Firestore auto-save fails
    const adviceRes = await request(app)
      .post('/api/advice')
      .set('Authorization', 'Bearer token-farmer-a')
      .send({
        crop: 'onion',
        mandi: 'durg',
        quantity_quintals: 20,
        storage: 'UP_TO_1_WEEK',
        language: 'en',
      });
    expect(adviceRes.status).toBe(200);
    expect(adviceRes.body.meta.historySaved).toBe(false);
    expect(adviceRes.body.advice.verdict).toBeDefined();
  });

  it('includes owner-only firestore.rules and firebase.json configuration', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rules).toContain('request.auth.uid == userId');
    expect(rules).toContain('isOwner(uid)');
    expect(rules).toContain('match /advice/{adviceId}');
    expect(rules).toContain('allow read, write: if false');

    const fbJson = fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8');
    expect(JSON.parse(fbJson)).toMatchObject({ firestore: { rules: 'firestore.rules' } });
  });
});
