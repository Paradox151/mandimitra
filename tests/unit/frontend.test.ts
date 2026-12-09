import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initAboutPage } from '../../src/client/about.js';
import { initAdvisorPage } from '../../src/client/advisor.js';
import type { AdviceResponse, MetaResponse } from '../../src/client/types.js';
import { resetVoiceStateForTest, waitForVoices } from '../../src/client/voice.js';

const SAMPLE_META: MetaResponse = {
  crops: [
    {
      id: 'onion',
      nameEn: 'Onion',
      nameHi: 'प्याज़',
      perishable: true,
      maxRecommendedHoldDays: 15,
      storageCostPerQuintalPerDay: 3.5,
      spoilageRatePercentPerDay: 0.35,
    },
    {
      id: 'soybean',
      nameEn: 'Soybean',
      nameHi: 'सोयाबीन',
      perishable: false,
      maxRecommendedHoldDays: 21,
      storageCostPerQuintalPerDay: 2,
      spoilageRatePercentPerDay: 0.06,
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
  storageOptions: [
    { id: 'NONE', maxDays: 0 },
    { id: 'UP_TO_1_WEEK', maxDays: 7 },
    { id: 'UP_TO_2_WEEKS', maxDays: 14 },
    { id: 'UP_TO_1_MONTH', maxDays: 30 },
  ],
  languages: ['hi', 'en'],
  assumptions: {
    transportCostPerKmPerQuintal: 0.5,
    dataLabel: 'Sample data for demonstration',
  },
};

function makeAdvicePayload(overrides: Partial<AdviceResponse> = {}): AdviceResponse {
  return {
    request: {
      crop: 'onion',
      mandi: 'durg',
      quantityQuintals: 20,
      storage: 'UP_TO_2_WEEKS',
      language: 'hi',
    },
    advice: {
      verdict: 'HOLD',
      hold_days: 6,
      sell_fraction_now: 0,
      confidence: 'HIGH',
      confidence_score: 78,
      expected_price_range_per_quintal: { low: 2450, high: 2780 },
      expected_net_gain_inr: 6400,
      reasoning: [
        'दुर्ग मंडी में प्याज़ का भाव बढ़ रहा है।',
        'आवक सामान्य से कम है।',
        '6 दिन रुकने से शुद्ध लाभ मिल सकता है।',
      ],
      risks: [
        { type: 'PRICE_VOLATILITY', severity: 'MEDIUM', message: 'भाव में हल्का उतार-चढ़ाव संभव है।' },
      ],
      best_selling_window: { start_in_days: 5, end_in_days: 7 },
      summary_one_line: '6 दिन रुकने से लगभग ₹6,400 अधिक मिल सकते हैं।',
      voice_script: 'प्याज़ को 6 दिन रोकें। लगभग 6400 रुपये अधिक मिल सकते हैं क्योंकि आवक कम है।',
      source: 'gemini',
    },
    economics: {
      recommended: {
        holdDays: 6,
        projectedPricePerQuintal: 2620,
        grossPriceGainPerQuintal: 420,
        grossGainInr: 8400,
        storageCostInr: 420,
        spoilageLossInr: 1580,
        netGainInr: 6400,
        netGainPerQuintal: 320,
      },
      bestUnconstrained: {
        holdDays: 6,
        projectedPricePerQuintal: 2620,
        grossPriceGainPerQuintal: 420,
        grossGainInr: 8400,
        storageCostInr: 420,
        spoilageLossInr: 1580,
        netGainInr: 6400,
        netGainPerQuintal: 320,
      },
      assumptions: {
        storageCostPerQuintalPerDay: 3.5,
        spoilageRatePercentPerDay: 0.35,
        transportCostPerKmPerQuintal: 0.5,
      },
    },
    data_summary: {
      currentPricePerQuintal: 2200,
      movingAvg4Week: 2150,
      movingAvg12Week: 2050,
      trendSlopePerWeek: 55,
      trendRSquared: 0.68,
      seasonalityIndex: 1.05,
      volatilityPercent: 8.2,
      anomalyCount: 0,
      arrivalPressure: {
        ratio: 0.8,
        recentAverage: 1200,
        baselineAverage: 1500,
        pressure: 'LOW',
        priceBias: 'UPWARD',
      },
      weatherAvailable: true,
      weatherRisk: { score: 15, flags: [], spoilageAlert: false },
      dataQuality: 'HIGH',
    },
    chart: {
      historical: [
        { date: '2026-11-23', price: 2100 },
        { date: '2026-11-30', price: 2150 },
        { date: '2026-12-07', price: 2200 },
      ],
      forecast: [
        { day: 1, date: '2026-12-08', predictedPrice: 2260, lowPrice: 2190, highPrice: 2330 },
        { day: 6, date: '2026-12-13', predictedPrice: 2620, lowPrice: 2450, highPrice: 2780 },
      ],
      recommendedSellDay: 6,
    },
    mandi_comparison: [],
    meta: {
      source: 'gemini',
      cached: false,
      weatherAvailable: true,
      dataLabel: 'Sample data for demonstration',
      generatedAt: '2026-12-09T06:00:00Z',
    },
    ...overrides,
  };
}

function setupDom(htmlFile: 'index.html' | 'about.html'): {
  dom: JSDOM;
  speakSpy: ReturnType<typeof vi.fn>;
  cancelSpy: ReturnType<typeof vi.fn>;
} {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'public', htmlFile), 'utf8');
  const dom = new JSDOM(html, { url: 'http://localhost:8080/' });
  const speakSpy = vi.fn();
  const cancelSpy = vi.fn();

  class MockUtterance {
    public lang = 'hi-IN';
    public rate = 1;
    public onstart: (() => void) | null = null;
    public onend: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public text: string;
    public constructor(text: string) {
      this.text = text;
    }
  }

  Object.defineProperty(globalThis, 'window', { value: dom.window, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true });
  Object.defineProperty(globalThis, 'navigator', {
    value: dom.window.navigator,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'Option', { value: dom.window.Option, configurable: true });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
    value: MockUtterance,
    configurable: true,
  });
  Object.defineProperty(dom.window, 'speechSynthesis', {
    value: {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [{ lang: 'hi-IN', name: 'Mock Hindi', localService: true }],
      speak: speakSpy,
      cancel: cancelSpy,
      resume: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
    configurable: true,
  });
  resetVoiceStateForTest();
  return { dom, speakSpy, cancelSpy };
}

describe('Phase 5 Frontend Core (Advisor, About, Voice, Chart, i18n)', () => {
  afterEach(() => {
    resetVoiceStateForTest();
    vi.restoreAllMocks();
  });

  it('defaults to Hindi, loads /api/meta, and switches language via header toggle', async () => {
    const { dom } = setupDom('index.html');
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/meta')) {
        return new Response(JSON.stringify(SAMPLE_META), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    await initAdvisorPage(fetchMock as unknown as typeof fetch);
    const doc = dom.window.document;

    expect(doc.documentElement.lang).toBe('hi');
    expect(doc.getElementById('hero-title')?.textContent).toContain('आज बेचें');
    expect(doc.getElementById('crop-select')?.querySelectorAll('option')).toHaveLength(3);

    doc.getElementById('lang-toggle')?.click();
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.getElementById('hero-title')?.textContent).toContain('Sell today or hold');
    expect(doc.getElementById('lang-toggle')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('validates manual form fields and blocks invalid submissions', async () => {
    const { dom } = setupDom('index.html');
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/meta')) {
        return new Response(JSON.stringify(SAMPLE_META), { status: 200 });
      }
      return new Response(JSON.stringify(makeAdvicePayload()), { status: 200 });
    });

    await initAdvisorPage(fetchMock as unknown as typeof fetch);
    const doc = dom.window.document;
    (doc.getElementById('quantity-input') as HTMLInputElement).value = '0';
    doc
      .getElementById('advice-form')
      ?.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));

    expect(doc.getElementById('crop-error')?.hidden).toBe(false);
    expect(doc.getElementById('mandi-error')?.hidden).toBe(false);
    expect(doc.getElementById('quantity-error')?.hidden).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1); // only /api/meta
  });

  it('renders advice result, net-profit breakdown, SVG chart, accessible table, and voice controls', async () => {
    const { dom, speakSpy, cancelSpy } = setupDom('index.html');
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/meta')) {
        return new Response(JSON.stringify(SAMPLE_META), { status: 200 });
      }
      return new Response(JSON.stringify(makeAdvicePayload()), { status: 200 });
    });

    await initAdvisorPage(fetchMock as unknown as typeof fetch);
    const doc = dom.window.document;

    (doc.getElementById('crop-select') as HTMLSelectElement).value = 'onion';
    (doc.getElementById('mandi-select') as HTMLSelectElement).value = 'durg';
    (doc.getElementById('quantity-input') as HTMLInputElement).value = '20';
    (doc.getElementById('storage-select') as HTMLSelectElement).value = 'UP_TO_2_WEEKS';
    doc
      .getElementById('advice-form')
      ?.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));

    await vi.waitFor(() => {
      expect(doc.querySelector('.result-card')).not.toBeNull();
    });

    const resultText = doc.getElementById('advice-result')?.textContent ?? '';
    expect(resultText).toContain('रुकें (HOLD)');
    expect(resultText).toContain('6,400');
    expect(resultText).toContain('Sample data for demonstration');
    expect(doc.querySelectorAll('.reasons-list li')).toHaveLength(3);
    expect(doc.querySelector('.risk-badge')?.textContent).toContain('मध्यम');

    // Chart + accessible table alternative
    expect(doc.querySelector('svg.price-chart-svg[role="img"]')).not.toBeNull();
    expect(doc.querySelector('svg.price-chart-svg title')).not.toBeNull();
    expect(doc.querySelector('svg.price-chart-svg desc')).not.toBeNull();
    expect(doc.querySelector('.chart-hist-line')).not.toBeNull();
    expect(doc.querySelector('.chart-forecast-line')).not.toBeNull();
    expect(doc.querySelectorAll('.chart-table-details tbody tr')).toHaveLength(5);

    // Speech synthesis auto-speak, replay, and stop
    expect(speakSpy).toHaveBeenCalledTimes(1);
    doc.getElementById('replay-voice-btn')?.click();
    expect(speakSpy).toHaveBeenCalledTimes(2);
    doc.getElementById('stop-voice-btn')?.click();
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('displays missing weather and low data quality notices without crashing', async () => {
    const { dom } = setupDom('index.html');
    const lowWeatherAdvice = makeAdvicePayload({
      data_summary: {
        ...makeAdvicePayload().data_summary,
        weatherAvailable: false,
        dataQuality: 'LOW',
      },
      meta: {
        ...makeAdvicePayload().meta,
        weatherAvailable: false,
      },
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/meta')) {
        return new Response(JSON.stringify(SAMPLE_META), { status: 200 });
      }
      return new Response(JSON.stringify(lowWeatherAdvice), { status: 200 });
    });

    await initAdvisorPage(fetchMock as unknown as typeof fetch);
    const doc = dom.window.document;
    (doc.getElementById('crop-select') as HTMLSelectElement).value = 'onion';
    (doc.getElementById('mandi-select') as HTMLSelectElement).value = 'durg';
    doc
      .getElementById('advice-form')
      ?.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));

    await vi.waitFor(() => {
      expect(doc.querySelectorAll('.notice-banner').length).toBe(2);
    });
  });

  it('handles intent clarification flow and never auto-speaks API errors', async () => {
    const { dom, speakSpy } = setupDom('index.html');
    let adviceAttempts = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/meta')) {
        return new Response(JSON.stringify(SAMPLE_META), { status: 200 });
      }
      if (url.includes('/api/intent')) {
        return new Response(
          JSON.stringify({
            understood: false,
            crop: 'onion',
            mandi: null,
            quantity_quintals: 20,
            storage: null,
            language: 'hi',
            clarification_question: 'कौन सी मंडी में बेचेंगे?',
            source: 'gemini',
          }),
          { status: 200 },
        );
      }
      adviceAttempts += 1;
      if (adviceAttempts === 1) {
        return new Response(
          JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Slow down' } }),
          {
            status: 429,
          },
        );
      }
      return new Response(JSON.stringify(makeAdvicePayload()), { status: 200 });
    });

    await initAdvisorPage(fetchMock as unknown as typeof fetch);
    const doc = dom.window.document;
    (doc.getElementById('transcript-input') as HTMLTextAreaElement).value = '20 quintal pyaz';
    doc.getElementById('submit-transcript-btn')?.click();

    await vi.waitFor(() => {
      expect(doc.getElementById('clarification-box')?.hidden).toBe(false);
    });
    const firstChoice = doc.querySelector(
      '#clarification-box button.btn-choice',
    ) as HTMLButtonElement;
    expect(firstChoice).not.toBeNull();
    firstChoice.click();

    await vi.waitFor(() => {
      expect(doc.getElementById('global-error')?.hidden).toBe(false);
    });
    expect(doc.getElementById('global-error')?.textContent).toContain('Slow down');
    expect(speakSpy).not.toHaveBeenCalled();
  });

  it('handles unsupported SpeechRecognition, mic permission denied, and successful voice input', async () => {
    const { dom } = setupDom('index.html');
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/meta')) {
        return new Response(JSON.stringify(SAMPLE_META), { status: 200 });
      }
      if (url.includes('/api/intent')) {
        return new Response(
          JSON.stringify({
            understood: true,
            crop: 'onion',
            mandi: 'durg',
            quantity_quintals: 20,
            storage: 'UP_TO_2_WEEKS',
            language: 'hi',
            clarification_question: null,
            source: 'gemini',
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(makeAdvicePayload()), { status: 200 });
    });

    await initAdvisorPage(fetchMock as unknown as typeof fetch);
    const doc = dom.window.document;

    // Unsupported in JSDOM by default
    expect(doc.getElementById('manual-form-section')?.hidden).toBe(false);
    doc.getElementById('mic-button')?.click();
    expect(doc.getElementById('global-error')?.hidden).toBe(false);

    // Mock permission-denied error
    const handlers: {
      onerror: ((e: { error: string }) => void) | null;
      onresult:
        | ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void)
        | null;
    } = { onerror: null, onresult: null };
    class MockSpeechRecognition {
      public lang = 'hi-IN';
      public interimResults = true;
      public continuous = false;
      public maxAlternatives = 1;
      public onresult: typeof handlers.onresult = null;
      public onerror: typeof handlers.onerror = null;
      public onend: (() => void) | null = null;
      public start(): void {
        handlers.onerror = this.onerror;
        handlers.onresult = this.onresult;
      }
      public stop(): void {}
    }
    Object.assign(dom.window, { SpeechRecognition: MockSpeechRecognition });

    doc.getElementById('mic-button')?.click();
    handlers.onerror?.({ error: 'not-allowed' });
    expect(doc.getElementById('global-error')?.textContent).toContain('माइक');

    // Successful final voice transcript -> auto intent -> auto advice
    doc.getElementById('mic-button')?.click();
    handlers.onresult?.({
      results: [{ isFinal: true, 0: { transcript: '20 quintal onion durg' } }],
    });

    await vi.waitFor(() => {
      expect(doc.querySelector('.result-card')).not.toBeNull();
    });
  });

  it('handles /api/meta load error and toggles /about page language', async () => {
    const { dom: advisorDom } = setupDom('index.html');
    const failingFetch = vi.fn(async () => new Response('down', { status: 503 }));
    await initAdvisorPage(failingFetch as unknown as typeof fetch);
    expect(advisorDom.window.document.getElementById('global-error')?.hidden).toBe(false);

    const { dom: aboutDom } = setupDom('about.html');
    initAboutPage();
    const aboutDoc = aboutDom.window.document;
    expect(aboutDoc.documentElement.lang).toBe('hi');
    expect(aboutDoc.getElementById('about-title')?.textContent).toContain('मंडी मित्र');

    aboutDoc.getElementById('lang-toggle')?.click();
    expect(aboutDoc.documentElement.lang).toBe('en');
    expect(aboutDoc.getElementById('about-title')?.textContent).toBe('How MandiMitra Works');
    expect(aboutDoc.getElementById('about-hybrid-body')?.textContent).toContain('Gemini');
  });

  it('proceeds from English transcript directly to advice and handles speech playback lifecycle', async () => {
    const { dom, speakSpy, cancelSpy } = setupDom('index.html');
    const spokenUtterances: Array<{
      text: string;
      lang: string;
      voice: { lang: string; name: string } | null;
      onstart: (() => void) | null;
      onend: (() => void) | null;
      onerror: ((e: { error: string }) => void) | null;
    }> = [];
    let isSpeaking = false;

    speakSpy.mockImplementation((utterance: (typeof spokenUtterances)[number]) => {
      spokenUtterances.push(utterance);
      isSpeaking = true;
      utterance.onstart?.();
    });
    cancelSpy.mockImplementation(() => {
      isSpeaking = false;
    });
    Object.defineProperty(dom.window, 'speechSynthesis', {
      value: {
        get speaking() {
          return isSpeaking;
        },
        pending: false,
        paused: false,
        getVoices: () => [
          { lang: 'en-IN', name: 'English India' },
          { lang: 'hi-IN', name: 'Hindi India' },
        ],
        speak: speakSpy,
        cancel: cancelSpy,
        resume: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/meta')) {
        return new Response(JSON.stringify(SAMPLE_META), { status: 200 });
      }
      if (url.includes('/api/intent')) {
        return new Response(
          JSON.stringify({
            understood: true,
            crop: 'onion',
            mandi: 'durg',
            quantity_quintals: 20,
            storage: null,
            language: 'en',
            clarification_question: null,
            source: 'rules-fallback',
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(makeAdvicePayload()), { status: 200 });
    });

    await initAdvisorPage(fetchMock as unknown as typeof fetch);
    const doc = dom.window.document;
    doc.getElementById('lang-toggle')?.click();
    (doc.getElementById('transcript-input') as HTMLTextAreaElement).value =
      'I have 20 quintals of onion in Durg, should I sell today or hold?';
    doc.getElementById('submit-transcript-btn')?.click();

    await vi.waitFor(() => {
      expect(doc.querySelector('.result-card')).not.toBeNull();
    });
    expect(spokenUtterances[0]?.lang).toBe('en-IN');
    expect(spokenUtterances[0]?.voice?.lang).toBe('en-IN');
    expect(doc.getElementById('voice-playback-status')?.textContent).toContain('Speaking');

    // Stop cancels active speech and updates status
    doc.getElementById('stop-voice-btn')?.click();
    expect(cancelSpy).toHaveBeenCalled();
    expect(doc.getElementById('voice-playback-status')?.textContent).toContain('stopped');

    // Replay invokes speech synthesis with voice_script; error callback updates status cleanly
    doc.getElementById('replay-voice-btn')?.click();
    const replayed = spokenUtterances[spokenUtterances.length - 1];
    expect(replayed?.text).toBe(makeAdvicePayload().advice.voice_script);
    replayed?.onerror?.({ error: 'synthesis-failed' });
    expect(doc.getElementById('voice-playback-status')?.textContent).toContain('Could not play');

    // If utterance ends without ever starting (no audio/voice output), report honest failure
    speakSpy.mockImplementationOnce((utterance: (typeof spokenUtterances)[number]) => {
      spokenUtterances.push(utterance);
      utterance.onend?.();
    });
    doc.getElementById('replay-voice-btn')?.click();
    expect(doc.getElementById('voice-playback-status')?.textContent).toContain('Could not play');

    // Unsupported speechSynthesis shows feedback instead of claiming playback started
    Object.defineProperty(dom.window, 'speechSynthesis', {
      value: undefined,
      configurable: true,
    });
    doc.getElementById('replay-voice-btn')?.click();
    expect(doc.getElementById('voice-playback-status')?.textContent).toContain('not supported');
  });

  it('selects Hindi voice after voiceschanged and distinguishes missing Hindi voice fallback', async () => {
    const { dom, speakSpy, cancelSpy } = setupDom('index.html');
    let currentVoices: Array<{ lang: string; name: string; localService: boolean }> = [];
    const listeners = new Map<string, Set<() => void>>();
    const spoken: Array<{ lang: string; voice: { lang: string; name: string } | null }> = [];

    speakSpy.mockImplementation(
      (u: { lang: string; voice: { lang: string; name: string } | null; onstart?: () => void }) => {
        spoken.push(u);
        u.onstart?.();
      },
    );

    Object.defineProperty(dom.window, 'speechSynthesis', {
      value: {
        speaking: false,
        pending: false,
        paused: false,
        getVoices: () => currentVoices,
        speak: speakSpy,
        cancel: cancelSpy,
        resume: vi.fn(),
        addEventListener: (ev: string, fn: () => void) => {
          const set = listeners.get(ev) ?? new Set<() => void>();
          set.add(fn);
          listeners.set(ev, set);
        },
        removeEventListener: (ev: string, fn: () => void) => {
          listeners.get(ev)?.delete(fn);
        },
      },
      configurable: true,
    });

    // Simulate delayed voiceschanged loading Google Hindi voice
    const waitPromise = waitForVoices(200);
    currentVoices = [
      { lang: 'en-US', name: 'Microsoft David', localService: true },
      { lang: 'hi-IN', name: 'Google हिन्दी', localService: false },
    ];
    for (const fn of listeners.get('voiceschanged') ?? []) {
      fn();
    }
    const loaded = await waitPromise;
    expect(loaded).toHaveLength(2);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/meta')) {
        return new Response(JSON.stringify(SAMPLE_META), { status: 200 });
      }
      return new Response(JSON.stringify(makeAdvicePayload()), { status: 200 });
    });

    await initAdvisorPage(fetchMock as unknown as typeof fetch);
    const doc = dom.window.document;
    (doc.getElementById('crop-select') as HTMLSelectElement).value = 'onion';
    (doc.getElementById('mandi-select') as HTMLSelectElement).value = 'durg';
    doc
      .getElementById('advice-form')
      ?.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));

    await vi.waitFor(() => {
      expect(doc.querySelector('.result-card')).not.toBeNull();
    });
    expect(spoken[0]?.lang).toBe('hi-IN');
    expect(spoken[0]?.voice?.name).toBe('Google हिन्दी');
    expect(doc.getElementById('voice-playback-status')?.textContent).toContain(
      'बोलकर सुनाई जा रही है',
    );

    // Now simulate browser with ONLY English voice (no Hindi voice)
    currentVoices = [{ lang: 'en-US', name: 'Microsoft David', localService: true }];
    for (const fn of listeners.get('voiceschanged') ?? []) {
      fn();
    }
    doc.getElementById('replay-voice-btn')?.click();
    const fallbackUtterance = spoken[spoken.length - 1];
    expect(fallbackUtterance?.lang).toBe('hi-IN');
    expect(fallbackUtterance?.voice ?? null).toBeNull();
    expect(doc.getElementById('voice-playback-status')?.textContent).toContain('हिन्दी आवाज़');
  });
});
