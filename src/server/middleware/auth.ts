import type { RequestHandler, Response } from 'express';
import type { AuthenticatedUser, AuthVerifier } from '../../services/firebase.js';
import type { Logger } from '../logger.js';
import { AppError } from './errorHandler.js';
import { asyncHandler } from './validate.js';

const AUTH_USER_LOCAL_KEY = 'authUser';

/**
 * Extracts a Bearer token from an Authorization header, returning null if absent or malformed.
 */
export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  return match?.[1] ?? null;
}

/**
 * Returns the authenticated user attached to response locals, if any.
 */
export function getAuthUser(res: Response): AuthenticatedUser | undefined {
  const value: unknown = res.locals[AUTH_USER_LOCAL_KEY];
  if (value !== null && typeof value === 'object' && 'uid' in value) {
    return value as AuthenticatedUser;
  }
  return undefined;
}

/**
 * Returns the authenticated user attached to response locals, or throws 401 UNAUTHORIZED.
 */
export function requireAuthUser(res: Response): AuthenticatedUser {
  const user = getAuthUser(res);
  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
  }
  return user;
}

function setAuthUser(res: Response, user: AuthenticatedUser): void {
  res.locals[AUTH_USER_LOCAL_KEY] = user;
}

/**
 * Enforces Firebase ID token authentication via Authorization: Bearer <token>.
 */
export function createRequireAuth(authVerifier: AuthVerifier | null): RequestHandler {
  return asyncHandler(async (req, res, next) => {
    const token = extractBearerToken(req.header('authorization'));
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required. Please sign in.');
    }
    if (!authVerifier) {
      throw new AppError(
        503,
        'AUTH_NOT_CONFIGURED',
        'Firebase authentication is not configured on this server.',
      );
    }
    const user = await authVerifier.verifyIdToken(token);
    setAuthUser(res, user);
    next();
  });
}

/**
 * Verifies a Firebase ID token when provided, while allowing unauthenticated requests through.
 */
export function createOptionalAuth(
  authVerifier: AuthVerifier | null,
  logger?: Logger,
): RequestHandler {
  return asyncHandler(async (req, res, next) => {
    const token = extractBearerToken(req.header('authorization'));
    if (!token || !authVerifier) {
      next();
      return;
    }
    try {
      const user = await authVerifier.verifyIdToken(token);
      setAuthUser(res, user);
    } catch (err) {
      logger?.warn('optional_auth_ignored', {
        reason: err instanceof Error ? err.message : 'invalid_token',
      });
    }
    next();
  });
}
