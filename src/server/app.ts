import path from 'node:path';
import compression from 'compression';
import express, { type Express } from 'express';
import { getEnv, type Env } from './env.js';
import { createLogger, type Logger } from './logger.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import {
  createApiRateLimiter,
  createCorsMiddleware,
  createSecurityHeadersMiddleware,
} from './middleware/security.js';
import { createHealthRouter } from './routes/health.js';

/**
 * Optional dependencies injected into createApp for testability and decoupling.
 */
export interface AppDependencies {
  env?: Env;
  logger?: Logger;
  apiRateLimitMax?: number;
}

/**
 * Constructs and configures the Express application without binding a network port.
 */
export function createApp(deps: AppDependencies = {}): Express {
  const env = deps.env ?? getEnv();
  const logger = deps.logger ?? createLogger({ level: env.LOG_LEVEL });
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(createSecurityHeadersMiddleware());
  app.use(compression());
  app.use(createCorsMiddleware(env));
  app.use(express.json({ limit: '10kb' }));
  app.use(createRequestLogger(logger));
  app.use('/api', createApiRateLimiter(deps.apiRateLimitMax ?? 30));

  app.use('/api/health', createHealthRouter(env));
  app.use('/api', notFoundHandler);

  const publicDir = path.resolve(process.cwd(), 'public');
  app.use(express.static(publicDir));

  app.use(createErrorHandler(logger));

  return app;
}
