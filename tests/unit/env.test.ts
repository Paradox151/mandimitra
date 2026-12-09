import { afterEach, describe, expect, it } from 'vitest';
import { getEnv, parseEnv, resetEnvCache } from '../../src/server/env.js';

describe('env configuration', () => {
  afterEach(() => {
    resetEnvCache();
  });

  it('applies safe defaults when optional environment variables are omitted', () => {
    const env = parseEnv({});
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(8080);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.AI_PROVIDER).toBe('gemini-api');
    expect(env.GEMINI_MODEL).toBe('gemini-2.5-flash');
    expect(env.GOOGLE_CLOUD_LOCATION).toBe('us-central1');
  });

  it('accepts valid vertex configuration', () => {
    const env = parseEnv({
      NODE_ENV: 'production',
      PORT: '9000',
      LOG_LEVEL: 'warn',
      AI_PROVIDER: 'vertex',
      GOOGLE_CLOUD_PROJECT: 'mandimitra-prod',
      GOOGLE_CLOUD_LOCATION: 'asia-south1',
    });
    expect(env.NODE_ENV).toBe('production');
    expect(env.PORT).toBe(9000);
    expect(env.AI_PROVIDER).toBe('vertex');
    expect(env.GOOGLE_CLOUD_PROJECT).toBe('mandimitra-prod');
  });

  it('fails fast when AI_PROVIDER=vertex without GOOGLE_CLOUD_PROJECT', () => {
    expect(() =>
      parseEnv({
        AI_PROVIDER: 'vertex',
      }),
    ).toThrow(/GOOGLE_CLOUD_PROJECT/);
  });

  it('fails fast on invalid PORT or AI_PROVIDER', () => {
    expect(() => parseEnv({ PORT: '70000' })).toThrow(/Invalid environment configuration/);
    expect(() => parseEnv({ PORT: 'not-a-port' })).toThrow(/Invalid environment configuration/);
    expect(() => parseEnv({ AI_PROVIDER: 'openai' })).toThrow(/Invalid environment configuration/);
  });

  it('caches process environment in getEnv until resetEnvCache is called', () => {
    const first = getEnv();
    const second = getEnv();
    expect(first).toBe(second);
    resetEnvCache();
    const third = getEnv();
    expect(third).toEqual(first);
  });
});
