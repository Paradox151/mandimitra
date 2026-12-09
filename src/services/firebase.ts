import { applicationDefault, cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { Env } from '../server/env.js';
import type { Logger } from '../server/logger.js';
import { AppError } from '../server/middleware/errorHandler.js';

/**
 * Verified identity extracted from a Firebase ID token.
 */
export interface AuthenticatedUser {
  uid: string;
  email?: string;
  name?: string;
  isAnonymous: boolean;
}

/**
 * Server-side contract for verifying Firebase ID tokens.
 */
export interface AuthVerifier {
  verifyIdToken(idToken: string): Promise<AuthenticatedUser>;
}

/**
 * Public Firebase Web SDK configuration safe to expose via GET /api/config.
 */
export interface FirebasePublicConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

/**
 * Result of initializing Firebase Admin services.
 */
export interface FirebaseServerServices {
  authVerifier: AuthVerifier | null;
  firestore: Firestore | null;
}

const VERIFY_TIMEOUT_MS = 10_000;

/**
 * Returns public Firebase Web SDK configuration when all client env vars are present.
 */
export function getPublicFirebaseConfig(env: Env): FirebasePublicConfig | null {
  const {
    FIREBASE_WEB_API_KEY,
    FIREBASE_WEB_AUTH_DOMAIN,
    FIREBASE_WEB_PROJECT_ID,
    FIREBASE_WEB_APP_ID,
  } = env;
  if (
    !FIREBASE_WEB_API_KEY ||
    !FIREBASE_WEB_AUTH_DOMAIN ||
    !FIREBASE_WEB_PROJECT_ID ||
    !FIREBASE_WEB_APP_ID
  ) {
    return null;
  }
  return {
    apiKey: FIREBASE_WEB_API_KEY,
    authDomain: FIREBASE_WEB_AUTH_DOMAIN,
    projectId: FIREBASE_WEB_PROJECT_ID,
    appId: FIREBASE_WEB_APP_ID,
  };
}

function hasServiceAccountCredentials(env: Env): boolean {
  return Boolean(env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY);
}

/**
 * Indicates whether Firebase Admin credentials or Cloud Run ADC project config exist.
 */
export function isFirebaseAdminConfigured(env: Env): boolean {
  return (
    hasServiceAccountCredentials(env) ||
    (env.AI_PROVIDER === 'vertex' && env.FIREBASE_PROJECT_ID.length > 0)
  );
}

function resolveOrCreateAdminApp(env: Env): App {
  const existing = getApps()[0];
  if (existing) {
    return existing;
  }
  if (hasServiceAccountCredentials(env)) {
    return initializeApp({
      credential: cert({
        projectId: env.FIREBASE_PROJECT_ID,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
      projectId: env.FIREBASE_PROJECT_ID,
    });
  }
  return initializeApp({
    credential: applicationDefault(),
    projectId: env.FIREBASE_PROJECT_ID,
  });
}

function buildFirebaseAuthVerifier(auth: Auth, logger?: Logger): AuthVerifier {
  return {
    async verifyIdToken(idToken: string): Promise<AuthenticatedUser> {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error('Firebase token verification timed out'));
          }, VERIFY_TIMEOUT_MS);
        });
        const decoded = await Promise.race([auth.verifyIdToken(idToken, true), timeoutPromise]);
        const provider = decoded.firebase?.sign_in_provider;
        const name = typeof decoded['name'] === 'string' ? decoded['name'] : undefined;
        return {
          uid: decoded.uid,
          ...(decoded.email ? { email: decoded.email } : {}),
          ...(name ? { name } : {}),
          isAnonymous: provider === 'anonymous',
        };
      } catch (err) {
        logger?.warn('firebase_token_invalid', {
          reason: err instanceof Error ? err.message : 'unknown_error',
        });
        throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired authentication token');
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }
    },
  };
}

/**
 * Safely initializes Firebase Admin Auth verifier and Firestore client when configured.
 */
export function createFirebaseServices(env: Env, logger?: Logger): FirebaseServerServices {
  if (!isFirebaseAdminConfigured(env)) {
    return { authVerifier: null, firestore: null };
  }
  try {
    const app = resolveOrCreateAdminApp(env);
    const auth = getAuth(app);
    const firestore = getFirestore(app);
    return {
      authVerifier: buildFirebaseAuthVerifier(auth, logger),
      firestore,
    };
  } catch (err) {
    logger?.error('firebase_init_failed', {
      reason: err instanceof Error ? err.message : 'unknown_error',
    });
    return { authVerifier: null, firestore: null };
  }
}

/**
 * In-memory token verifier for deterministic unit and Supertest API tests.
 */
export class InMemoryAuthVerifier implements AuthVerifier {
  private readonly tokens: Map<string, AuthenticatedUser>;

  /**
   * Initializes pre-registered mock tokens mapped to authenticated users.
   */
  public constructor(entries: Record<string, AuthenticatedUser> = {}) {
    this.tokens = new Map(Object.entries(entries));
  }

  /**
   * Resolves a mocked token or throws 401 UNAUTHORIZED.
   */
  public async verifyIdToken(idToken: string): Promise<AuthenticatedUser> {
    const user = this.tokens.get(idToken);
    if (!user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired authentication token');
    }
    return user;
  }
}
