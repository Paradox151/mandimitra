import path from 'node:path';
import compression from 'compression';
import express, { type Express } from 'express';
import { createAiClient, type AiClient } from '../ai/client.js';
import { AdviceCache } from '../services/adviceCache.js';
import { createCsvPriceRepository, type PriceRepository } from '../services/prices.js';
import { createOpenMeteoWeatherService, type WeatherService } from '../services/weather.js';
import { getEnv, type Env } from './env.js';
import { createLogger, type Logger } from './logger.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import {
  createAiRateLimiter,
  createApiRateLimiter,
  createCorsMiddleware,
  createSecurityHeadersMiddleware,
} from './middleware/security.js';
import { createAdviceRouter, type AdviceApiResponse } from './routes/advice.js';
import { createHealthRouter } from './routes/health.js';
import { createIntentRouter } from './routes/intent.js';
import { createMetaRouter } from './routes/meta.js';

/**
 * Optional dependencies injected into createApp for testability and decoupling.
 */
export interface AppDependencies {
  env?: Env;
  logger?: Logger;
  apiRateLimitMax?: number;
  aiRateLimitMax?: number;
  priceRepo?: PriceRepository;
  weatherService?: WeatherService;
  aiClient?: AiClient;
  adviceCache?: AdviceCache<AdviceApiResponse>;
  nowFn?: () => number;
}

function createLazyCsvPriceRepository(env: Env, logger: Logger): PriceRepository {
  let repoPromise: Promise<PriceRepository> | undefined;
  const loadOnce = (): Promise<PriceRepository> => {
    if (!repoPromise) {
      repoPromise = createCsvPriceRepository({
        dataGovApiKey: env.DATA_GOV_API_KEY,
        logger,
      });
    }
    return repoPromise;
  };
  return {
    getSeries: async (crop, mandi) => (await loadOnce()).getSeries(crop, mandi),
    getLatestPricesByCrop: async (crop) => (await loadOnce()).getLatestPricesByCrop(crop),
  };
}

/**
 * Constructs and configures the Express application without binding a network port.
 */
export function createApp(deps: AppDependencies = {}): Express {
  const env = deps.env ?? getEnv();
  const logger = deps.logger ?? createLogger({ level: env.LOG_LEVEL });
  const priceRepo = deps.priceRepo ?? createLazyCsvPriceRepository(env, logger);
  const weatherService = deps.weatherService ?? createOpenMeteoWeatherService({ logger });
  const aiClient = deps.aiClient ?? createAiClient({ env, logger });
  const adviceCache =
    deps.adviceCache ?? new AdviceCache<AdviceApiResponse>(deps.nowFn ? { nowFn: deps.nowFn } : {});
  const aiLimiter = createAiRateLimiter(deps.aiRateLimitMax ?? 10);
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
  app.use('/api/meta', createMetaRouter());
  app.use('/api/intent', aiLimiter, createIntentRouter(aiClient));
  app.use(
    '/api/advice',
    aiLimiter,
    createAdviceRouter({
      priceRepo,
      weatherService,
      aiClient,
      adviceCache,
      ...(deps.nowFn ? { nowFn: deps.nowFn } : {}),
    }),
  );
  app.use('/api', notFoundHandler);

  const publicDir = path.resolve(process.cwd(), 'public');
  app.get('/about', (_req, res) => {
    res.sendFile(path.join(publicDir, 'about.html'));
  });
  app.use(express.static(publicDir));
  app.use(createErrorHandler(logger));

  return app;
}
