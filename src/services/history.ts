import crypto from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { CropId, MandiId, StorageCapability } from '../analytics/cropConfig.js';
import type { DataQualityLevel, Verdict } from '../analytics/types.js';
import type { Logger } from '../server/logger.js';
import { AppError } from '../server/middleware/errorHandler.js';
import { withPromiseTimeout } from './asyncUtils.js';

/**
 * Advice summary persisted under users/{uid}/advice/{adviceId}.
 */
export interface SavedAdviceRecord {
  id: string;
  uid: string;
  crop: CropId;
  mandi: MandiId;
  quantityQuintals: number;
  storage: StorageCapability;
  language: 'hi' | 'en';
  verdict: Verdict;
  holdDays: number;
  sellFractionNow: number;
  expectedNetGainInr: number;
  expectedPriceRangePerQuintal: { low: number; high: number };
  summaryOneLine: string;
  reasoning: string[];
  dataQuality: DataQualityLevel;
  weatherAvailable: boolean;
  source: 'gemini' | 'rules-fallback';
  dataLabel: string;
  createdAt: string;
}

/**
 * Input required to save an advice entry for an authenticated user.
 */
export type SavedAdviceInput = Omit<SavedAdviceRecord, 'id' | 'uid' | 'createdAt'> & {
  createdAt?: string;
};

/**
 * User preferences stored at users/{uid}.
 */
export interface UserProfile {
  uid: string;
  language: 'hi' | 'en';
  homeMandi?: MandiId;
  crops?: CropId[];
  updatedAt: string;
}

/**
 * Allowed partial preference updates for PUT /api/profile.
 */
export interface UserProfileUpdate {
  language?: 'hi' | 'en';
  homeMandi?: MandiId | null;
  crops?: CropId[];
}

/**
 * Persistence contract for authenticated user advice history and preferences.
 */
export interface HistoryRepository {
  saveAdvice(uid: string, input: SavedAdviceInput): Promise<SavedAdviceRecord>;
  listAdvice(uid: string, limit?: number): Promise<SavedAdviceRecord[]>;
  deleteAdvice(uid: string, adviceId: string): Promise<boolean>;
  getProfile(uid: string): Promise<UserProfile>;
  updateProfile(uid: string, update: UserProfileUpdate): Promise<UserProfile>;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_LIMIT = 25;

async function runFirestoreWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  logger?: Logger,
  operation = 'firestore_operation',
): Promise<T> {
  try {
    return await withPromiseTimeout(
      promise,
      timeoutMs,
      `${operation} timed out after ${timeoutMs}ms`,
    );
  } catch (err) {
    logger?.error('firestore_operation_failed', {
      operation,
      reason: err instanceof Error ? err.message : 'unknown_error',
    });
    throw new AppError(
      503,
      'HISTORY_UNAVAILABLE',
      'Could not access saved advice history right now. Please try again.',
    );
  }
}

function defaultProfile(uid: string): UserProfile {
  return {
    uid,
    language: 'hi',
    updatedAt: new Date(0).toISOString(),
  };
}

function buildAdviceRecord(uid: string, input: SavedAdviceInput): SavedAdviceRecord {
  return {
    id: crypto.randomUUID(),
    uid,
    crop: input.crop,
    mandi: input.mandi,
    quantityQuintals: input.quantityQuintals,
    storage: input.storage,
    language: input.language,
    verdict: input.verdict,
    holdDays: input.holdDays,
    sellFractionNow: input.sellFractionNow,
    expectedNetGainInr: input.expectedNetGainInr,
    expectedPriceRangePerQuintal: input.expectedPriceRangePerQuintal,
    summaryOneLine: input.summaryOneLine,
    reasoning: [...input.reasoning],
    dataQuality: input.dataQuality,
    weatherAvailable: input.weatherAvailable,
    source: input.source,
    dataLabel: input.dataLabel,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}

function mergeUserProfile(
  uid: string,
  current: UserProfile,
  update: UserProfileUpdate,
): UserProfile {
  const homeMandi = update.homeMandi === null ? undefined : (update.homeMandi ?? current.homeMandi);
  const crops = update.crops !== undefined ? [...update.crops] : current.crops;
  return {
    uid,
    language: update.language ?? current.language,
    ...(homeMandi !== undefined ? { homeMandi } : {}),
    ...(crops !== undefined ? { crops: [...crops] } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function normalizeFirestoreProfile(uid: string, raw: Partial<UserProfile>): UserProfile {
  return {
    uid,
    language: raw.language === 'en' ? 'en' : 'hi',
    ...(raw.homeMandi ? { homeMandi: raw.homeMandi } : {}),
    ...(Array.isArray(raw.crops) ? { crops: raw.crops } : {}),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

async function saveAdviceToFirestore(
  firestore: Firestore,
  uid: string,
  input: SavedAdviceInput,
  timeoutMs: number,
  logger?: Logger,
): Promise<SavedAdviceRecord> {
  const record = buildAdviceRecord(uid, input);
  const docRef = firestore.collection('users').doc(uid).collection('advice').doc(record.id);
  await runFirestoreWithTimeout(docRef.set(record), timeoutMs, logger, 'saveAdvice');
  return record;
}

async function listAdviceFromFirestore(
  firestore: Firestore,
  uid: string,
  limit: number,
  timeoutMs: number,
  logger?: Logger,
): Promise<SavedAdviceRecord[]> {
  const safeLimit = Math.min(50, Math.max(1, limit));
  const queryRef = firestore
    .collection('users')
    .doc(uid)
    .collection('advice')
    .orderBy('createdAt', 'desc')
    .limit(safeLimit);
  const snapshot = await runFirestoreWithTimeout(queryRef.get(), timeoutMs, logger, 'listAdvice');
  return snapshot.docs.map((doc) => doc.data() as SavedAdviceRecord);
}

async function deleteAdviceFromFirestore(
  firestore: Firestore,
  uid: string,
  adviceId: string,
  timeoutMs: number,
  logger?: Logger,
): Promise<boolean> {
  const docRef = firestore.collection('users').doc(uid).collection('advice').doc(adviceId);
  const existing = await runFirestoreWithTimeout(
    docRef.get(),
    timeoutMs,
    logger,
    'getAdviceForDelete',
  );
  if (!existing.exists) {
    return false;
  }
  await runFirestoreWithTimeout(docRef.delete(), timeoutMs, logger, 'deleteAdvice');
  return true;
}

async function getProfileFromFirestore(
  firestore: Firestore,
  uid: string,
  timeoutMs: number,
  logger?: Logger,
): Promise<UserProfile> {
  const docRef = firestore.collection('users').doc(uid);
  const snap = await runFirestoreWithTimeout(docRef.get(), timeoutMs, logger, 'getProfile');
  if (!snap.exists) {
    return defaultProfile(uid);
  }
  return normalizeFirestoreProfile(uid, snap.data() as Partial<UserProfile>);
}

/**
 * Creates a Firestore-backed HistoryRepository scoped strictly to users/{uid}.
 */
export function createFirestoreHistoryRepository(
  firestore: Firestore,
  logger?: Logger,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): HistoryRepository {
  return {
    saveAdvice: (uid, input) => saveAdviceToFirestore(firestore, uid, input, timeoutMs, logger),
    listAdvice: (uid, limit = DEFAULT_LIMIT) =>
      listAdviceFromFirestore(firestore, uid, limit, timeoutMs, logger),
    deleteAdvice: (uid, adviceId) =>
      deleteAdviceFromFirestore(firestore, uid, adviceId, timeoutMs, logger),
    getProfile: (uid) => getProfileFromFirestore(firestore, uid, timeoutMs, logger),
    async updateProfile(uid, update): Promise<UserProfile> {
      const current = await getProfileFromFirestore(firestore, uid, timeoutMs, logger);
      const next = mergeUserProfile(uid, current, update);
      const docRef = firestore.collection('users').doc(uid);
      await runFirestoreWithTimeout(docRef.set(next), timeoutMs, logger, 'updateProfile');
      return next;
    },
  };
}

/**
 * In-memory HistoryRepository enforcing per-user UID isolation for tests.
 */
export class InMemoryHistoryRepository implements HistoryRepository {
  private readonly adviceByUid = new Map<string, SavedAdviceRecord[]>();
  private readonly profileByUid = new Map<string, UserProfile>();
  private counter = 0;

  /**
   * Saves an advice record in memory under the owner's UID.
   */
  public async saveAdvice(uid: string, input: SavedAdviceInput): Promise<SavedAdviceRecord> {
    this.counter += 1;
    const id = `adv_${this.counter}`;
    const record: SavedAdviceRecord = {
      ...input,
      id,
      uid,
      reasoning: [...input.reasoning],
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    const items = this.adviceByUid.get(uid) ?? [];
    items.push(record);
    this.adviceByUid.set(uid, items);
    return record;
  }

  /**
   * Lists the authenticated user's saved advice sorted newest first.
   */
  public async listAdvice(uid: string, limit = DEFAULT_LIMIT): Promise<SavedAdviceRecord[]> {
    const items = [...(this.adviceByUid.get(uid) ?? [])];
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return items.slice(0, Math.min(50, Math.max(1, limit)));
  }

  /**
   * Deletes an advice record only if it belongs to the given UID.
   */
  public async deleteAdvice(uid: string, adviceId: string): Promise<boolean> {
    const items = this.adviceByUid.get(uid) ?? [];
    const index = items.findIndex((item) => item.id === adviceId);
    if (index === -1) {
      return false;
    }
    items.splice(index, 1);
    this.adviceByUid.set(uid, items);
    return true;
  }

  /**
   * Returns stored preferences or defaults for the given UID.
   */
  public async getProfile(uid: string): Promise<UserProfile> {
    return this.profileByUid.get(uid) ?? defaultProfile(uid);
  }

  /**
   * Updates stored preferences for the given UID.
   */
  public async updateProfile(uid: string, update: UserProfileUpdate): Promise<UserProfile> {
    const current = await this.getProfile(uid);
    const next = mergeUserProfile(uid, current, update);
    this.profileByUid.set(uid, next);
    return next;
  }
}
