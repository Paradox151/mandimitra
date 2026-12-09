import 'dotenv/config';
import { createCsvPriceRepository } from '../services/prices.js';
import { createApp } from './app.js';
import { getEnv } from './env.js';
import { createLogger } from './logger.js';

async function startServer(): Promise<void> {
  try {
    const env = getEnv();
    const logger = createLogger({ level: env.LOG_LEVEL });
    const priceRepo = await createCsvPriceRepository({
      dataGovApiKey: env.DATA_GOV_API_KEY,
      logger,
    });
    const app = createApp({ env, logger, priceRepo });

    app.listen(env.PORT, '0.0.0.0', () => {
      logger.info('server_started', {
        host: '0.0.0.0',
        port: env.PORT,
        environment: env.NODE_ENV,
        aiProvider: env.AI_PROVIDER,
      });
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to start server';
    process.stderr.write(
      `${JSON.stringify({ timestamp: new Date().toISOString(), level: 'error', message })}\n`,
    );
    process.exit(1);
  }
}

void startServer();
