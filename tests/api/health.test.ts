import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app.js';
import { parseEnv } from '../../src/server/env.js';
import { createLogger } from '../../src/server/logger.js';

function createTestApp(apiRateLimitMax = 30): ReturnType<typeof createApp> {
  const env = parseEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
    AI_PROVIDER: 'gemini-api',
    GEMINI_API_KEY: 'test-fake-gemini-key-only',
  });
  const logger = createLogger({
    level: 'error',
    writeStdout: () => undefined,
    writeStderr: () => undefined,
  });
  return createApp({ env, logger, apiRateLimitMax });
}

describe('GET /api/health and core server middleware', () => {
  it('returns 200 ok status without leaking secrets', async () => {
    const app = createTestApp();
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      service: 'mandimitra',
      environment: 'test',
      aiProvider: 'gemini-api',
    });
    expect(typeof res.body.timestamp).toBe('string');
    expect(typeof res.body.uptimeSeconds).toBe('number');
    expect(JSON.stringify(res.body)).not.toContain('test-fake-gemini-key-only');
  });

  it('sets security headers and removes x-powered-by', async () => {
    const app = createTestApp();
    const res = await request(app).get('/api/health');

    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('returns 404 structured error for unknown /api routes', async () => {
    const app = createTestApp();
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });

  it('rejects oversized payloads above 10kb', async () => {
    const app = createTestApp();
    const oversizedPayload = { data: 'x'.repeat(12 * 1024) };
    const res = await request(app).post('/api/health').send(oversizedPayload);

    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body too large',
      },
    });
  });

  it('enforces API rate limits with 429', async () => {
    const app = createTestApp(2);
    const first = await request(app).get('/api/health');
    const second = await request(app).get('/api/health');
    const third = await request(app).get('/api/health');

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('RATE_LIMITED');
  });
});
