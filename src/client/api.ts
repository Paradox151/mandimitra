import type { LanguageCode } from './i18n/types.js';
import type {
  AdviceRequestPayload,
  AdviceResponse,
  IntentResponse,
  MetaResponse,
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
 * Requests structured Sell vs. Hold advice from POST /api/advice.
 */
export async function postAdvice(
  payload: AdviceRequestPayload,
  fetchFn: typeof fetch = fetch,
): Promise<AdviceResponse> {
  const response = await fetchFn('/api/advice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiResponse<AdviceResponse>(response);
}
