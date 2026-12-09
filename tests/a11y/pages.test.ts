import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app.js';
import { parseEnv } from '../../src/server/env.js';
import { createLogger } from '../../src/server/logger.js';
import { InMemoryPriceRepository } from '../../src/services/prices.js';
import { InMemoryWeatherService } from '../../src/services/weather.js';

const silentLogger = createLogger({
  level: 'error',
  writeStdout: () => undefined,
  writeStderr: () => undefined,
});

function createTestApp(): ReturnType<typeof createApp> {
  return createApp({
    env: parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error', CORS_ORIGIN: '' }),
    logger: silentLogger,
    priceRepo: new InMemoryPriceRepository([]),
    weatherService: new InMemoryWeatherService(),
  });
}

function assertPageAccessibility(html: string, expectedLang: string): void {
  const dom = new JSDOM(html);
  const doc = dom.window.document;

  expect(doc.documentElement.getAttribute('lang')).toBe(expectedLang);
  expect(doc.querySelectorAll('h1')).toHaveLength(1);
  expect(doc.querySelector('a.skip-link[href="#main-content"]')).not.toBeNull();
  expect(doc.querySelector('header')).not.toBeNull();
  expect(doc.querySelector('nav')).not.toBeNull();
  expect(doc.querySelector('main#main-content')).not.toBeNull();
  expect(doc.querySelector('footer')).not.toBeNull();

  const viewport = doc.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
  expect(viewport).toContain('width=device-width');
  expect(viewport).not.toContain('user-scalable=no');

  const fields = doc.querySelectorAll('input, select, textarea');
  for (const field of fields) {
    const id = field.getAttribute('id');
    expect(id).toBeTruthy();
    const label = doc.querySelector(`label[for="${id}"]`);
    expect(label).not.toBeNull();
    expect(label?.textContent?.trim().length).toBeGreaterThan(0);
  }
}

describe('Served HTML pages, accessibility landmarks, CSS tokens, and CORS', () => {
  it('serves accessible / and /about HTML pages with landmarks, single h1, and labels', async () => {
    const app = createTestApp();

    const homeRes = await request(app).get('/');
    expect(homeRes.status).toBe(200);
    expect(homeRes.headers['content-type']).toContain('text/html');
    assertPageAccessibility(homeRes.text, 'hi');

    const homeDoc = new JSDOM(homeRes.text).window.document;
    const micBtn = homeDoc.querySelector('button#mic-button');
    expect(micBtn).not.toBeNull();
    expect(micBtn?.getAttribute('type')).toBe('button');
    expect(micBtn?.getAttribute('aria-describedby')).toBe('mic-status');
    expect(micBtn?.textContent?.trim().length).toBeGreaterThan(0);

    const aboutRes = await request(app).get('/about');
    expect(aboutRes.status).toBe(200);
    expect(aboutRes.headers['content-type']).toContain('text/html');
    assertPageAccessibility(aboutRes.text, 'hi');

    const historyRes = await request(app).get('/history');
    expect(historyRes.status).toBe(200);
    expect(historyRes.headers['content-type']).toContain('text/html');
    assertPageAccessibility(historyRes.text, 'hi');
  });

  it('rejects unapproved cross-origin requests when CORS_ORIGIN is unset', async () => {
    const app = createTestApp();
    const res = await request(app).get('/api/meta').set('Origin', 'https://unapproved.example');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('serves styles.css with WCAG palette, tap targets, responsive 320px-720px rules, and reduced motion', async () => {
    const app = createTestApp();
    const cssRes = await request(app).get('/styles.css');
    expect(cssRes.status).toBe(200);
    const css = cssRes.text.toLowerCase();

    expect(css).toContain('#1b5e20');
    expect(css).toContain('#b26a00');
    expect(css).toContain('#fafaf5');
    expect(css).toContain('#1a1a1a');
    expect(css).toContain('#b00020');
    expect(css).toContain('max-width: 720px');
    expect(css).toContain('min-width: 96px');
    expect(css).toContain('min-height: 48px');
    expect(css).toContain('1.125rem');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('prefers-color-scheme: dark');
    expect(css).toContain('outline: 3px solid');

    const publicDir = path.resolve(process.cwd(), 'public');
    const totalBytes =
      fs.statSync(path.join(publicDir, 'index.html')).size +
      fs.statSync(path.join(publicDir, 'about.html')).size +
      fs.statSync(path.join(publicDir, 'styles.css')).size;
    expect(totalBytes).toBeLessThan(60 * 1024);
  });
});
