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
      const extracted = await aiClient.extractIntent(parsed.transcript);
      if (parsed.language && extracted.source === 'rules-fallback') {
        const question =
          parsed.language === 'hi'
            ? 'माफ़ करें, आपकी बात स्पष्ट नहीं हो सकी। कृपया नीचे दिए गए फॉर्म का उपयोग करें।'
            : 'Sorry, I could not understand clearly. Please use the simple form below.';
        res.status(200).json({
          ...extracted,
          language: parsed.language,
          clarification_question: question,
        });
        return;
      }
      res.status(200).json(extracted);
    }),
  );

  return router;
}
