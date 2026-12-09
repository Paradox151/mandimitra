import 'dotenv/config';
import { createApp } from './app.js';
import { getEnv } from './env.js';
import { createLogger } from './logger.js';

function startServer(): void {
  try {
    const env = getEnv();
    const logger = createLogger({ level: env.LOG_LEVEL });
    const app = createApp({ env, logger });

    app.listen(env.PORT, () => {
      logger.info('server_started', {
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

startServer();
