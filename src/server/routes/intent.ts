import { Router } from 'express';
import { z } from 'zod';
import type { AiClient } from '../../ai/client.js';
import { asyncHandler, parseBody } from '../middleware/validate.js';

const intentRequestSchema = z.object({
  transcript: z
    .string()
    .trim()
    .min(1, 'Transcript is required')
    .max(300, 'Transcript must be at most 300 characters'),
  language: z.enum(['hi', 'en']).optional(),
});

/**
 * Creates the POST /api/intent router for bounded voice transcript extraction.
 */
export function createIntentRouter(aiClient: AiClient): Router {
  const router = Router();

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const parsed = parseBody(intentRequestSchema, req.body);
      const extracted = await aiClient.extractIntent(parsed.transcript, parsed.language);
      res.status(200).json(extracted);
    }),
  );

  return router;
}
