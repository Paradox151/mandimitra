import type { LanguageCode } from './i18n/types.js';
import type {
  AdviceRequestPayload,
  AdviceResponse,
  FirebaseConfigResponse,
  IntentResponse,
  MetaResponse,
  SavedAdviceRecord,
  UserProfile,
  UserProfileUpdate,
} from './types.js';

/**
 * Typed client error carrying server status and machine code.
 */
export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  /**
   * Constructs a client-side API error from HTTP status and error code.
   */
  public constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

async function parseApiResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & {
    error?: { code?: string; message?: string };
  };
  if (!response.ok) {
    const code = payload?.error?.code ?? 'HTTP_ERROR';
    const message = payload?.error?.message ?? `Request failed (${response.status})`;
    throw new ApiClientError(response.status, code, message);
  }
  return payload;
}

/**
 * Loads crops, mandis, storage options, and assumptions from GET /api/meta.
 */
export async function fetchMeta(fetchFn: typeof fetch = fetch): Promise<MetaResponse> {
  const response = await fetchFn('/api/meta', { headers: { Accept: 'application/json' } });
  return parseApiResponse<MetaResponse>(response);
}

/**
 * Sends a bounded voice transcript to POST /api/intent.
 */
export async function postIntent(
  transcript: string,
  language: LanguageCode,
  fetchFn: typeof fetch = fetch,
): Promise<IntentResponse> {
  const response = await fetchFn('/api/intent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ transcript: transcript.trim().slice(0, 300), language }),
  });
  return parseApiResponse<IntentResponse>(response);
}

/**
 * Requests structured Sell vs. Hold advice from POST /api/advice (attaching auth token when signed in).
 */
export async function postAdvice(
  payload: AdviceRequestPayload,
  fetchFn: typeof fetch = fetch,
  authToken?: string | null,
): Promise<AdviceResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  const response = await fetchFn('/api/advice', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseApiResponse<AdviceResponse>(response);
}

/**
 * Loads public Firebase Web SDK config from GET /api/config.
 */
export async function fetchFirebaseConfig(
  fetchFn: typeof fetch = fetch,
): Promise<FirebaseConfigResponse> {
  const response = await fetchFn('/api/config', { headers: { Accept: 'application/json' } });
  return parseApiResponse<FirebaseConfigResponse>(response);
}

/**
 * Lists saved advice history for the signed-in user from GET /api/history.
 */
export async function fetchHistory(
  authToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ items: SavedAdviceRecord[] }> {
  const response = await fetchFn('/api/history', {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
  });
  return parseApiResponse<{ items: SavedAdviceRecord[] }>(response);
}

/**
 * Deletes a saved advice entry belonging to the signed-in user via DELETE /api/history/:id.
 */
export async function deleteHistoryEntry(
  authToken: string,
  id: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ deleted: boolean; id: string }> {
  const response = await fetchFn(`/api/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
  });
  return parseApiResponse<{ deleted: boolean; id: string }>(response);
}

/**
 * Loads signed-in user preferences from GET /api/profile.
 */
export async function fetchProfile(
  authToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ profile: UserProfile }> {
  const response = await fetchFn('/api/profile', {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
  });
  return parseApiResponse<{ profile: UserProfile }>(response);
}

/**
 * Saves user preferences via PUT /api/profile.
 */
export async function updateProfile(
  authToken: string,
  update: UserProfileUpdate,
  fetchFn: typeof fetch = fetch,
): Promise<{ profile: UserProfile }> {
  const response = await fetchFn('/api/profile', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify(update),
  });
  return parseApiResponse<{ profile: UserProfile }>(response);
}
