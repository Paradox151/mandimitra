import { Router } from 'express';
import type { Env } from '../env.js';

/**
 * Creates the health check router reporting non-sensitive service status.
 */
export function createHealthRouter(env: Env): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'mandimitra',
      environment: env.NODE_ENV,
      aiProvider: env.AI_PROVIDER,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  return router;
}
