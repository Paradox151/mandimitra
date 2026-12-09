import cors from 'cors';
import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as helmetModule from 'helmet';
import type { Env } from '../env.js';

/**
 * Builds the strict Helmet security headers and Content Security Policy middleware.
 */
export function createSecurityHeadersMiddleware(): RequestHandler {
  return helmetModule.default({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://www.gstatic.com', 'https://apis.google.com'],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: [
          "'self'",
          'https://identitytoolkit.googleapis.com',
          'https://securetoken.googleapis.com',
          'https://firestore.googleapis.com',
          'https://api.open-meteo.com',
        ],
        frameSrc: ["'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  });
}

/**
 * Builds the CORS middleware using the configured allowed origin or same-origin only.
 */
export function createCorsMiddleware(env: Env): RequestHandler {
  if (env.CORS_ORIGIN.length === 0) {
    return cors({ origin: false });
  }
  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  return cors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  });
}

/**
 * Builds the global API rate limiter (30 requests per minute per IP).
 */
export function createApiRateLimiter(maxRequests = 30): RequestHandler {
  return rateLimit({
    windowMs: 60 * 1000,
    max: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please wait a minute and try again.',
      },
    },
  });
}

/**
 * Builds the stricter rate limiter (10 requests per minute per IP) for AI endpoints.
 */
export function createAiRateLimiter(maxRequests = 10): RequestHandler {
  return createApiRateLimiter(maxRequests);
}
