import { describe, expect, it } from 'vitest';
import { createAiClient } from '../../src/ai/client.js';
import { parseIntentDeterministically } from '../../src/ai/intentFallback.js';
import { parseEnv } from '../../src/server/env.js';
import { createLogger } from '../../src/server/logger.js';

const silentLogger = createLogger({
  level: 'error',
  writeStdout: () => undefined,
  writeStderr: () => undefined,
});

describe('Deterministic intent fallback parser', () => {
  it('extracts English transcript with crop, mandi, and quantity in quintals', () => {
    const onionResult = parseIntentDeterministically(
      'I have 20 quintals of onion in Durg, should I sell today or hold?',
      'en',
    );
    expect(onionResult).toEqual({
      understood: true,
      crop: 'onion',
      mandi: 'durg',
      quantity_quintals: 20,
      storage: null,
      language: 'en',
      clarification_question: null,
    });

    const soybeanResult = parseIntentDeterministically(
      '15 quintals soybean in Raipur, I can store for one week.',
      'hi',
    );
    expect(soybeanResult).toEqual({
      understood: true,
      crop: 'soybean',
      mandi: 'raipur',
      quantity_quintals: 15,
      storage: 'UP_TO_1_WEEK',
      language: 'en',
      clarification_question: null,
    });
  });

  it('extracts Hindi and Hinglish transcripts including Devanagari digits and storage', () => {
    const hiResult = parseIntentDeterministically('मेरे पास २० क्विंटल प्याज़ है दुर्ग में, आज बेचूँ या रुकूँ?');
    expect(hiResult.understood).toBe(true);
    expect(hiResult.crop).toBe('onion');
    expect(hiResult.mandi).toBe('durg');
    expect(hiResult.quantity_quintals).toBe(20);
    expect(hiResult.language).toBe('hi');

    const storageResult = parseIntentDeterministically(
      'रायपुर में 15 क्विंटल सोयाबीन है, एक हफ्ता रख सकते हैं',
    );
    expect(storageResult.understood).toBe(true);
    expect(storageResult.crop).toBe('soybean');
    expect(storageResult.mandi).toBe('raipur');
    expect(storageResult.quantity_quintals).toBe(15);
    expect(storageResult.storage).toBe('UP_TO_1_WEEK');

    const hinglishKg = parseIntentDeterministically('500 kg tamatar bilaspur mandi mein 2 weeks');
    expect(hinglishKg.understood).toBe(true);
    expect(hinglishKg.crop).toBe('tomato');
    expect(hinglishKg.mandi).toBe('bilaspur');
    expect(hinglishKg.quantity_quintals).toBe(5);
    expect(hinglishKg.storage).toBe('UP_TO_2_WEEKS');
  });

  it('asks focused clarification when quantity or mandi is missing instead of fabricating values', () => {
    const missingQty = parseIntentDeterministically('I want to sell onion in Durg', 'en');
    expect(missingQty.understood).toBe(false);
    expect(missingQty.crop).toBe('onion');
    expect(missingQty.mandi).toBe('durg');
    expect(missingQty.quantity_quintals).toBeNull();
    expect(missingQty.clarification_question).toContain('quintals');

    const missingMandi = parseIntentDeterministically('I have 2 tons of wheat', 'en');
    expect(missingMandi.understood).toBe(false);
    expect(missingMandi.crop).toBe('wheat');
    expect(missingMandi.quantity_quintals).toBe(20);
    expect(missingMandi.mandi).toBeNull();
    expect(missingMandi.clarification_question).toContain('mandi');
  });

  it('parses valid transcripts through AiClient when Gemini API key is unavailable', async () => {
    const env = parseEnv({ AI_PROVIDER: 'gemini-api', GEMINI_API_KEY: '' });
    const client = createAiClient({ env, logger: silentLogger });

    const extracted = await client.extractIntent(
      'I have 20 quintals of onion in Durg, should I sell today or hold?',
      'en',
    );
    expect(extracted.source).toBe('rules-fallback');
    expect(extracted.understood).toBe(true);
    expect(extracted.crop).toBe('onion');
    expect(extracted.mandi).toBe('durg');
    expect(extracted.quantity_quintals).toBe(20);
  });
});
