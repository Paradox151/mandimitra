import { Router } from 'express';
import { getPublicFirebaseConfig } from '../../services/firebase.js';
import type { Env } from '../env.js';

/**
 * Creates GET /api/config serving public-only Firebase Web SDK configuration.
 */
export function createConfigRouter(env: Env): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const firebase = getPublicFirebaseConfig(env);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      firebaseConfigured: firebase !== null,
      firebase,
    });
  });

  return router;
}
