import path from 'node:path';
import compression from 'compression';
import express, { type Express } from 'express';
import { createAiClient, type AiClient } from '../ai/client.js';
import { AdviceCache } from '../services/adviceCache.js';
import { createFirebaseServices, type AuthVerifier } from '../services/firebase.js';
import { createFirestoreHistoryRepository, type HistoryRepository } from '../services/history.js';
import { createCsvPriceRepository, type PriceRepository } from '../services/prices.js';
import { createOpenMeteoWeatherService, type WeatherService } from '../services/weather.js';
import { getEnv, type Env } from './env.js';
import { createLogger, type Logger } from './logger.js';
import { createOptionalAuth, createRequireAuth } from './middleware/auth.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import {
  createAiRateLimiter,
  createApiRateLimiter,
  createCorsMiddleware,
  createSecurityHeadersMiddleware,
} from './middleware/security.js';
import { createAdviceRouter, type AdviceApiResponse } from './routes/advice.js';
import { createConfigRouter } from './routes/config.js';
import { createHealthRouter } from './routes/health.js';
import { createHistoryRouter } from './routes/history.js';
import { createIntentRouter } from './routes/intent.js';
import { createMetaRouter } from './routes/meta.js';
import { createProfileRouter } from './routes/profile.js';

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
  authVerifier?: AuthVerifier | null;
  historyRepo?: HistoryRepository | null;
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

interface ResolvedAppServices {
  env: Env;
  logger: Logger;
  priceRepo: PriceRepository;
  weatherService: WeatherService;
  aiClient: AiClient;
  authVerifier: AuthVerifier | null;
  historyRepo: HistoryRepository | null;
  adviceCache: AdviceCache<AdviceApiResponse>;
}

function resolveAppServices(deps: AppDependencies): ResolvedAppServices {
  const env = deps.env ?? getEnv();
  const logger = deps.logger ?? createLogger({ level: env.LOG_LEVEL });
  const firebaseDefaults =
    deps.authVerifier === undefined || deps.historyRepo === undefined
      ? createFirebaseServices(env, logger)
      : { authVerifier: null, firestore: null };
  const authVerifier =
    deps.authVerifier !== undefined ? deps.authVerifier : firebaseDefaults.authVerifier;
  const historyRepo =
    deps.historyRepo !== undefined
      ? deps.historyRepo
      : firebaseDefaults.firestore
        ? createFirestoreHistoryRepository(firebaseDefaults.firestore, logger)
        : null;
  return {
    env,
    logger,
    priceRepo: deps.priceRepo ?? createLazyCsvPriceRepository(env, logger),
    weatherService: deps.weatherService ?? createOpenMeteoWeatherService({ logger }),
    aiClient: deps.aiClient ?? createAiClient({ env, logger }),
    authVerifier,
    historyRepo,
    adviceCache:
      deps.adviceCache ??
      new AdviceCache<AdviceApiResponse>(deps.nowFn ? { nowFn: deps.nowFn } : {}),
  };
}

function mountApiRoutes(app: Express, services: ResolvedAppServices, deps: AppDependencies): void {
  const aiLimiter = createAiRateLimiter(deps.aiRateLimitMax ?? 10);
  app.use('/api', createApiRateLimiter(deps.apiRateLimitMax ?? 30));
  app.use('/api/health', createHealthRouter(services.env));
  app.use('/api/config', createConfigRouter(services.env));
  app.use('/api/meta', createMetaRouter());
  app.use('/api/intent', aiLimiter, createIntentRouter(services.aiClient));
  app.use(
    '/api/advice',
    aiLimiter,
    createOptionalAuth(services.authVerifier, services.logger),
    createAdviceRouter({
      priceRepo: services.priceRepo,
      weatherService: services.weatherService,
      aiClient: services.aiClient,
      adviceCache: services.adviceCache,
      historyRepo: services.historyRepo,
      logger: services.logger,
      ...(deps.nowFn ? { nowFn: deps.nowFn } : {}),
    }),
  );
  app.use(
    '/api/history',
    createRequireAuth(services.authVerifier),
    createHistoryRouter({ historyRepo: services.historyRepo }),
  );
  app.use(
    '/api/profile',
    createRequireAuth(services.authVerifier),
    createProfileRouter({ historyRepo: services.historyRepo }),
  );
  app.use('/api', notFoundHandler);
}

/**
 * Constructs and configures the Express application without binding a network port.
 */
export function createApp(deps: AppDependencies = {}): Express {
  const services = resolveAppServices(deps);
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(createSecurityHeadersMiddleware());
  app.use(compression());
  app.use(createCorsMiddleware(services.env));
  app.use(express.json({ limit: '10kb' }));
  app.use(createRequestLogger(services.logger));

  mountApiRoutes(app, services, deps);

  const publicDir = path.resolve(process.cwd(), 'public');
  app.get('/about', (_req, res) => {
    res.sendFile(path.join(publicDir, 'about.html'));
  });
  app.get('/history', (_req, res) => {
    res.sendFile(path.join(publicDir, 'history.html'));
  });
  app.use(express.static(publicDir));
  app.use(createErrorHandler(services.logger));

  return app;
}
