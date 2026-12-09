import serverless from 'serverless-http';
import { createApp, type AppDependencies } from '../../src/server/app.js';

/**
 * Minimal serverless event shape processed by the Netlify Express adapter.
 */
export interface NetlifyProxyEvent {
  path?: string;
  rawPath?: string;
  rawUrl?: string;
  httpMethod?: string;
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
  multiValueQueryStringParameters?: Record<string, string[] | undefined> | null;
  body?: string | null;
  isBase64Encoded?: boolean;
  requestContext?: Record<string, unknown>;
}

/**
 * Minimal Netlify / AWS Lambda response returned by serverless-http.
 */
export interface NetlifyProxyResponse {
  statusCode: number;
  headers?: Record<string, string | number | boolean>;
  multiValueHeaders?: Record<string, Array<string | number | boolean>>;
  body: string;
  isBase64Encoded?: boolean;
}

const NETLIFY_FN_PREFIX = '/.netlify/functions/api';

function extractRawUrlPathname(rawUrl: string | undefined): string | null {
  if (!rawUrl) {
    return null;
  }
  try {
    return new URL(rawUrl).pathname;
  } catch {
    return null;
  }
}

/**
 * Normalizes Netlify rewrite paths so Express always receives clean `/api/...` routes.
 */
export function normalizeNetlifyApiPath(rawPath: string | undefined, rawUrl?: string): string {
  const candidate =
    rawPath && rawPath.length > 0 ? rawPath : (extractRawUrlPathname(rawUrl) ?? '/api');
  let normalized = candidate;
  if (normalized === NETLIFY_FN_PREFIX || normalized === `${NETLIFY_FN_PREFIX}/`) {
    const fromRawUrl = extractRawUrlPathname(rawUrl);
    normalized = fromRawUrl && fromRawUrl.startsWith('/api') ? fromRawUrl : '/api';
  } else if (normalized.startsWith(`${NETLIFY_FN_PREFIX}/`)) {
    normalized = normalized.slice(NETLIFY_FN_PREFIX.length);
  }
  normalized = normalized.replace(/^\/api\/api(?=\/|$)/, '/api');
  if (normalized === '/' || normalized === '') {
    return '/api';
  }
  if (normalized !== '/api' && !normalized.startsWith('/api/')) {
    normalized = normalized.startsWith('/') ? `/api${normalized}` : `/api/${normalized}`;
  }
  return normalized;
}

function resolveClientIp(event: NetlifyProxyEvent): string {
  const headers = event.headers ?? {};
  const netlifyIp = headers['x-nf-client-connection-ip'] ?? headers['X-Nf-Client-Connection-Ip'];
  const forwardedFor = headers['x-forwarded-for'] ?? headers['X-Forwarded-For'];
  const firstForwarded = forwardedFor?.split(',')[0]?.trim();
  const identity = event.requestContext?.['identity'] as { sourceIp?: unknown } | undefined;
  const sourceIp = typeof identity?.sourceIp === 'string' ? identity.sourceIp : undefined;
  return netlifyIp || firstForwarded || sourceIp || '127.0.0.1';
}

/**
 * Creates a Netlify-compatible serverless handler wrapping the shared Express app.
 */
export function createNetlifyApiHandler(
  deps?: AppDependencies,
): (event: NetlifyProxyEvent, context?: Record<string, unknown>) => Promise<NetlifyProxyResponse> {
  const app = createApp(deps);
  const wrapped = serverless(app);
  return async (event, context = {}) => {
    const normalizedPath = normalizeNetlifyApiPath(event.rawPath ?? event.path, event.rawUrl);
    const clientIp = resolveClientIp(event);
    const prevContext = event.requestContext ?? {};
    const prevIdentity =
      prevContext['identity'] !== null && typeof prevContext['identity'] === 'object'
        ? (prevContext['identity'] as Record<string, unknown>)
        : {};
    const normalizedEvent: NetlifyProxyEvent = {
      ...event,
      path: normalizedPath,
      ...(event.rawPath !== undefined ? { rawPath: normalizedPath } : {}),
      requestContext: {
        ...prevContext,
        identity: {
          ...prevIdentity,
          sourceIp: clientIp,
        },
      },
    };
    return (await wrapped(normalizedEvent, context)) as NetlifyProxyResponse;
  };
}

/**
 * Default Netlify Function entrypoint invoked for `/api/*` requests.
 */
export const handler = createNetlifyApiHandler();
