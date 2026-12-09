import { describe, expect, it } from 'vitest';
import { AdviceCache } from '../../src/services/adviceCache.js';

describe('AdviceCache', () => {
  it('computes deterministic SHA-256 keys, evicts oldest entry, and expires entries after TTL', () => {
    let nowMs = 1_700_000_000_000;
    const cache = new AdviceCache<string>({ ttlMs: 1000, maxEntries: 2, nowFn: () => nowMs });

    const keyA = cache.buildKey({
      crop: 'onion',
      mandi: 'durg',
      quantityQuintals: 20,
      storage: 'UP_TO_1_WEEK',
      language: 'hi',
    });
    const keyB = cache.buildKey({
      crop: 'tomato',
      mandi: 'raipur',
      quantityQuintals: 10,
      storage: 'NONE',
      language: 'en',
    });
    const keyC = cache.buildKey({
      crop: 'potato',
      mandi: 'bilaspur',
      quantityQuintals: 15,
      storage: 'UP_TO_2_WEEKS',
      language: 'hi',
    });

    expect(keyA).toHaveLength(64);
    expect(keyA).not.toBe(keyB);

    cache.set(keyA, 'valA');
    cache.set(keyB, 'valB');
    // Touch keyA so keyB becomes oldest
    expect(cache.get(keyA)).toBe('valA');
    cache.set(keyC, 'valC');

    expect(cache.get(keyB)).toBeNull();
    expect(cache.get(keyA)).toBe('valA');
    expect(cache.get(keyC)).toBe('valC');

    nowMs += 1001;
    expect(cache.get(keyA)).toBeNull();
  });
});
