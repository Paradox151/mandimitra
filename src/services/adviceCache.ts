import crypto from 'node:crypto';
import type { AdviceRequestInputs } from '../analytics/types.js';

interface AdviceCacheEntry<T> {
  expiresAt: number;
  value: T;
}

/**
 * Options for configuring the in-memory advice response cache.
 */
export interface AdviceCacheOptions {
  ttlMs?: number;
  maxEntries?: number;
  nowFn?: () => number;
}

/**
 * Deterministic 10-minute bounded LRU cache for identical advice requests.
 */
export class AdviceCache<T> {
  private readonly cache = new Map<string, AdviceCacheEntry<T>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly nowFn: () => number;

  /**
   * Initializes the advice cache with TTL (default 10 minutes) and max entries.
   */
  public constructor(options: AdviceCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? 10 * 60 * 1000;
    this.maxEntries = options.maxEntries ?? 200;
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  /**
   * Computes a SHA-256 key from validated inputs, language, and current UTC date.
   */
  public buildKey(inputs: AdviceRequestInputs): string {
    const dateKey = new Date(this.nowFn()).toISOString().slice(0, 10);
    const canonical = JSON.stringify({
      crop: inputs.crop,
      mandi: inputs.mandi,
      quantityQuintals: inputs.quantityQuintals,
      storage: inputs.storage,
      language: inputs.language,
      date: dateKey,
    });
    return crypto.createHash('sha256').update(canonical).digest('hex');
  }

  /**
   * Retrieves a non-expired cached entry or null on miss/expiry.
   */
  public get(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt <= this.nowFn()) {
      this.cache.delete(key);
      return null;
    }
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.value;
  }

  /**
   * Stores an entry in the LRU cache with configured TTL.
   */
  public set(key: string, value: T): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, { expiresAt: this.nowFn() + this.ttlMs, value });
  }
}
