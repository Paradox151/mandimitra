import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import { compareMandis } from '../../src/analytics/economics.js';
import {
  createFirebaseAuthController,
  type FirebaseModularSdk,
  type FirebaseSdkUser,
} from '../../src/client/firebase.js';
import { initHistoryPage } from '../../src/client/history.js';
import { EN_STRINGS } from '../../src/client/i18n/en.js';
import { HI_STRINGS } from '../../src/client/i18n/hi.js';
import { renderAdviceResult } from '../../src/client/resultView.js';
import {
  buildShareSummaryText,
  renderShareCardToCanvas,
  shareOrDownloadAdviceCard,
} from '../../src/client/shareCard.js';
import type { AdviceResponse, MetaResponse } from '../../src/client/types.js';

const META: MetaResponse = {
  crops: [
    {
      id: 'tomato',
      nameEn: 'Tomato',
      nameHi: 'टमाटर',
      perishable: true,
      maxRecommendedHoldDays: 5,
      storageCostPerQuintalPerDay: 8,
      spoilageRatePercentPerDay: 2.5,
    },
  ],
  mandis: [
    {
      id: 'durg',
      nameEn: 'Durg (Bhilai-Durg)',
      nameHi: 'दुर्ग (भिलाई-दुर्ग)',
      coordinates: { lat: 21.1904, lon: 81.2849 },
    },
    {
      id: 'raipur',
      nameEn: 'Raipur',
      nameHi: 'रायपुर',
      coordinates: { lat: 21.2514, lon: 81.6296 },
    },
  ],
  storageOptions: [{ id: 'UP_TO_1_WEEK', maxDays: 7 }],
  languages: ['hi', 'en'],
  assumptions: {
    transportCostPerKmPerQuintal: 0.5,
    dataLabel: 'Sample data for demonstration',
  },
};

function makeTomatoAdvice(
  overrides: {
    weatherAvailable?: boolean;
    spoilageAlert?: boolean;
    heatWaveDays?: number;
  } = {},
): AdviceResponse {
  const weatherAvailable = overrides.weatherAvailable ?? true;
  const spoilageAlert = overrides.spoilageAlert ?? true;
  const heatWaveDays = overrides.heatWaveDays ?? 3;
  return {
    request: {
      crop: 'tomato',
      mandi: 'durg',
      quantityQuintals: 15,
      storage: 'UP_TO_1_WEEK',
      language: 'en',
    },
    advice: {
      verdict: 'SELL_NOW',
      hold_days: 0,
      sell_fraction_now: 1,
      confidence: weatherAvailable ? 'MEDIUM' : 'LOW',
      confidence_score: weatherAvailable ? 68 : 45,
      expected_price_range_per_quintal: { low: 1850, high: 1950 },
      expected_net_gain_inr: 0,
      reasoning: [
        'Forecast heat increases tomato spoilage risk.',
        'Raipur offers higher net price after freight.',
        'Estimated holding gain does not cover spoilage.',
      ],
      risks: [{ type: 'SPOILAGE', severity: 'HIGH', message: 'Heat wave above 40C expected.' }],
      best_selling_window: { start_in_days: 0, end_in_days: 0 },
      summary_one_line: 'Sell today due to high spoilage risk.',
      voice_script: 'Sell your tomato today because hot weather increases spoilage risk.',
      source: 'rules-fallback',
    },
    economics: {
      recommended: {
        holdDays: 0,
        projectedPricePerQuintal: 1900,
        grossPriceGainPerQuintal: 0,
        grossGainInr: 0,
        storageCostInr: 0,
        spoilageLossInr: 0,
        netGainInr: 0,
        netGainPerQuintal: 0,
      },
      bestUnconstrained: {
        holdDays: 0,
        projectedPricePerQuintal: 1900,
        grossPriceGainPerQuintal: 0,
        grossGainInr: 0,
        storageCostInr: 0,
        spoilageLossInr: 0,
        netGainInr: 0,
        netGainPerQuintal: 0,
      },
      assumptions: {
        storageCostPerQuintalPerDay: 8,
        spoilageRatePercentPerDay: 2.5,
        transportCostPerKmPerQuintal: 0.5,
      },
    },
    data_summary: {
      currentPricePerQuintal: 1900,
      movingAvg4Week: 1850,
      movingAvg12Week: 1800,
      trendSlopePerWeek: 10,
      trendRSquared: 0.4,
      seasonalityIndex: 1.0,
      volatilityPercent: 11,
      anomalyCount: 0,
      arrivalPressure: {
        ratio: 1,
        recentAverage: 1400,
        baselineAverage: 1400,
        pressure: 'NORMAL',
        priceBias: 'NEUTRAL',
      },
      weatherAvailable,
      weatherRisk: {
        score: spoilageAlert ? 75 : 10,
        flags: spoilageAlert ? ['HEAT_WAVE_SPOILAGE'] : [],
        heatWaveDays: weatherAvailable ? heatWaveDays : 0,
        heavyRainDays: 0,
        highHumidityDays: 0,
        spoilageAlert: weatherAvailable && spoilageAlert,
      },
      dataQuality: 'MEDIUM',
    },
    chart: {
      historical: [{ date: '2026-12-07', price: 1900 }],
      forecast: [
        { day: 1, date: '2026-12-08', predictedPrice: 1910, lowPrice: 1850, highPrice: 1950 },
      ],
      recommendedSellDay: 0,
    },
    mandi_comparison: [
      {
        mandi: 'raipur',
        nameEn: 'Raipur',
        nameHi: 'रायपुर',
        pricePerQuintal: 2150,
        distanceKm: 42,
        transportCostPerQuintal: 21,
        netPricePerQuintal: 2129,
        arrivalsQuintals: 1650,
        latestDate: '2026-12-07',
      },
      {
        mandi: 'durg',
        nameEn: 'Durg (Bhilai-Durg)',
        nameHi: 'दुर्ग (भिलाई-दुर्ग)',
        pricePerQuintal: 1900,
        distanceKm: 0,
        transportCostPerQuintal: 0,
        netPricePerQuintal: 1900,
        arrivalsQuintals: 980,
        latestDate: '2026-12-07',
      },
    ],
    meta: {
      source: 'rules-fallback',
      cached: false,
      weatherAvailable,
      dataLabel: 'Sample data for demonstration',
      generatedAt: '2026-12-09T10:00:00.000Z',
    },
  };
}

function createCanvasMockDom(): {
  dom: JSDOM;
  drawnText: string[];
  createObjectUrlSpy: ReturnType<typeof vi.fn>;
} {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost:8080/',
  });
  const drawnText: string[] = [];
  const origCreateElement = dom.window.document.createElement.bind(dom.window.document);

  vi.spyOn(dom.window.document, 'createElement').mockImplementation((tag: string) => {
    const elem = origCreateElement(tag);
    if (tag === 'canvas') {
      const fakeCtx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        fillText: vi.fn((text: string) => {
          drawnText.push(text);
        }),
        measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
      } as unknown as CanvasRenderingContext2D;
      Object.defineProperty(elem, 'getContext', { value: () => fakeCtx });
      Object.defineProperty(elem, 'toBlob', {
        value: (cb: (b: Blob | null) => void) => cb(new Blob(['png-bytes'], { type: 'image/png' })),
      });
    }
    return elem;
  });

  const createObjectUrlSpy = vi.fn(() => 'blob:mock-card');
  Object.defineProperty(globalThis.URL, 'createObjectURL', {
    value: createObjectUrlSpy,
    configurable: true,
  });
  Object.defineProperty(globalThis.URL, 'revokeObjectURL', {
    value: vi.fn(),
    configurable: true,
  });
  return { dom, drawnText, createObjectUrlSpy };
}

describe('Phase 8 Differentiators & Phase 7 Client Pages', () => {
  it('computes ranked mandi comparison preserving arrivals and data freshness', () => {
    const ranked = compareMandis(
      [
        { mandi: 'durg', pricePerQuintal: 1900, arrivalsQuintals: 980, latestDate: '2026-12-07' },
        {
          mandi: 'raipur',
          pricePerQuintal: 2150,
          arrivalsQuintals: 1650,
          latestDate: '2026-12-07',
        },
      ],
      { durg: 0, raipur: 42 },
      0.5,
    );
    expect(ranked[0]).toMatchObject({
      mandi: 'raipur',
      netPricePerQuintal: 2129,
      arrivalsQuintals: 1650,
      latestDate: '2026-12-07',
    });
    expect(ranked[1]?.mandi).toBe('durg');
  });

  it('renders spoilage alert, mandi comparison table, and handles missing weather gracefully', () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="out"></div></body></html>');
    globalThis.document = dom.window.document;
    const container = dom.window.document.getElementById('out') as HTMLElement;

    // High spoilage risk
    renderAdviceResult({
      container,
      data: makeTomatoAdvice({ weatherAvailable: true, spoilageAlert: true, heatWaveDays: 3 }),
      strings: EN_STRINGS,
      lang: 'en',
      meta: META,
      onReplay: vi.fn(),
      onStop: vi.fn(),
    });
    expect(container.querySelector('#spoilage-alert-box.spoilage-high')).not.toBeNull();
    expect(container.textContent).toContain('High Spoilage Alert');
    expect(container.textContent).toContain('3');
    expect(container.textContent).toContain('Raipur');
    expect(container.textContent).toContain('1650 qtl');
    expect(container.textContent).toContain('2026-12-07');
    expect(container.textContent).toContain('Sample/demo data');

    // Missing weather graceful state
    renderAdviceResult({
      container,
      data: makeTomatoAdvice({ weatherAvailable: false }),
      strings: EN_STRINGS,
      lang: 'en',
      meta: META,
      onReplay: vi.fn(),
      onStop: vi.fn(),
    });
    expect(container.querySelector('#spoilage-alert-box.spoilage-missing')).not.toBeNull();
    expect(container.textContent).toContain('Weather-Based Spoilage Check Unavailable');
    expect(container.textContent).toContain('2.5%');
  });

  it('draws 1080x1080 share card with disclaimer and handles Web Share + WhatsApp fallback', async () => {
    const { dom, drawnText, createObjectUrlSpy } = createCanvasMockDom();
    const adviceData = makeTomatoAdvice();

    const canvas = dom.window.document.createElement('canvas');
    renderShareCardToCanvas({
      canvas,
      data: adviceData,
      strings: HI_STRINGS,
      lang: 'hi',
      meta: META,
    });
    expect(canvas.width).toBe(1080);
    expect(canvas.height).toBe(1080);
    expect(drawnText.join(' ')).toContain('मंडी मित्र');
    expect(drawnText.join(' ')).toContain('नमूना डेटा');

    const summaryText = buildShareSummaryText({
      data: adviceData,
      strings: EN_STRINGS,
      lang: 'en',
      meta: META,
    });
    expect(summaryText).toContain('Tomato');
    expect(summaryText).toContain('Sample data');

    // Web Share API path
    const shareSpy = vi.fn().mockResolvedValue(undefined);
    const webShareRes = await shareOrDownloadAdviceCard({
      mode: 'whatsapp',
      data: adviceData,
      strings: EN_STRINGS,
      lang: 'en',
      meta: META,
      documentObj: dom.window.document,
      navigatorObj: {
        canShare: () => true,
        share: shareSpy,
      } as unknown as Navigator,
      windowObj: dom.window as unknown as Window,
    });
    expect(webShareRes.method).toBe('web-share');
    expect(shareSpy).toHaveBeenCalledTimes(1);

    // Download + wa.me fallback path when Web Share unavailable
    const openSpy = vi.fn();
    const fallbackRes = await shareOrDownloadAdviceCard({
      mode: 'whatsapp',
      data: adviceData,
      strings: EN_STRINGS,
      lang: 'en',
      meta: META,
      documentObj: dom.window.document,
      navigatorObj: {} as Navigator,
      windowObj: { open: openSpy } as unknown as Window,
    });
    expect(fallbackRes.method).toBe('download');
    expect(fallbackRes.whatsappUrl).toContain('https://wa.me/?text=');
    expect(createObjectUrlSpy).toHaveBeenCalled();
    expect(openSpy).toHaveBeenCalled();
  });

  it('lazy-loads Firebase Auth only on sign-in and renders History page with delete', async () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'public', 'history.html'), 'utf8');
    const dom = new JSDOM(html, { url: 'http://localhost:8080/history' });
    Object.assign(globalThis, {
      window: dom.window,
      document: dom.window.document,
      sessionStorage: dom.window.sessionStorage,
    });

    let authListener: ((user: FirebaseSdkUser | null) => void) | null = null;
    const mockUser: FirebaseSdkUser = {
      uid: 'u1',
      email: 'farmer@example.com',
      displayName: 'Ramesh',
      isAnonymous: false,
      getIdToken: async () => 'mock-id-token',
    };
    const sdkLoader = vi.fn(async (): Promise<FirebaseModularSdk> => ({
      initializeApp: () => ({}),
      getAuth: () => ({}),
      onAuthStateChanged: (_auth, cb) => {
        authListener = cb;
        cb(null);
        return () => undefined;
      },
      signInWithPopup: async () => {
        authListener?.(mockUser);
        return {};
      },
      signInAnonymously: async () => {
        authListener?.(mockUser);
        return {};
      },
      signOut: async () => {
        authListener?.(null);
      },
      createGoogleProvider: () => ({}),
    }));

    const items = [
      {
        id: 'adv_1',
        uid: 'u1',
        crop: 'tomato',
        mandi: 'durg',
        quantityQuintals: 15,
        storage: 'UP_TO_1_WEEK',
        language: 'en',
        verdict: 'SELL_NOW',
        holdDays: 0,
        sellFractionNow: 1,
        expectedNetGainInr: 0,
        expectedPriceRangePerQuintal: { low: 1850, high: 1950 },
        summaryOneLine: 'Sell today due to spoilage risk.',
        reasoning: ['Reason 1', 'Reason 2', 'Reason 3'],
        dataQuality: 'MEDIUM',
        weatherAvailable: true,
        source: 'rules-fallback',
        dataLabel: 'Sample data for demonstration',
        createdAt: '2026-12-09T10:00:00.000Z',
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/config')) {
        return new Response(
          JSON.stringify({
            firebaseConfigured: true,
            firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'a' },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/meta')) {
        return new Response(JSON.stringify(META), { status: 200 });
      }
      if (url.includes('/api/history/adv_1') && init?.method === 'DELETE') {
        items.splice(0, 1);
        return new Response(JSON.stringify({ deleted: true, id: 'adv_1' }), { status: 200 });
      }
      if (url.includes('/api/history')) {
        return new Response(JSON.stringify({ items }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    await initHistoryPage(fetchMock as unknown as typeof fetch, { sdkLoader });
    expect(sdkLoader).not.toHaveBeenCalled();

    // Trigger Google Sign-In on history prompt
    dom.window.document.getElementById('history-google-btn')?.click();
    await vi.waitFor(() => {
      expect(dom.window.document.querySelectorAll('.history-item-card')).toHaveLength(1);
    });
    expect(sdkLoader).toHaveBeenCalledTimes(1);

    // Delete item
    const delBtn = dom.window.document.querySelector('.history-delete-btn') as HTMLButtonElement;
    delBtn.click();
    await vi.waitFor(() => {
      expect(dom.window.document.querySelectorAll('.history-item-card')).toHaveLength(0);
    });

    // Standalone controller check when config missing
    const unconfCtrl = createFirebaseAuthController({
      fetchFn: (async () =>
        new Response(JSON.stringify({ firebaseConfigured: false, firebase: null }), {
          status: 200,
        })) as unknown as typeof fetch,
      sdkLoader,
    });
    await unconfCtrl.loadConfig();
    expect(unconfCtrl.isConfigured()).toBe(false);
  });
});
