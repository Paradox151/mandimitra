import { Router } from 'express';
import { z } from 'zod';
import type { HistoryRepository, UserProfileUpdate } from '../../services/history.js';
import { requireAuthUser } from '../middleware/auth.js';
import {
  asyncHandler,
  cropIdEnumSchema,
  languageEnumSchema,
  mandiIdEnumSchema,
  parseBody,
  requireHistoryRepository,
} from '../middleware/validate.js';

const profileUpdateSchema = z.object({
  language: languageEnumSchema.optional(),
  homeMandi: mandiIdEnumSchema.nullable().optional(),
  crops: z.array(cropIdEnumSchema).max(8).optional(),
});

/**
 * Creates GET/PUT /api/profile routes scoped to the authenticated user's UID.
 */
export function createProfileRouter(deps: { historyRepo: HistoryRepository | null }): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const user = requireAuthUser(res);
      const repo = requireHistoryRepository(deps.historyRepo, 'profile');
      const profile = await repo.getProfile(user.uid);
      res.status(200).json({ profile });
    }),
  );

  router.put(
    '/',
    asyncHandler(async (req, res) => {
      const user = requireAuthUser(res);
      const repo = requireHistoryRepository(deps.historyRepo, 'profile');
      const parsed = parseBody(profileUpdateSchema, req.body);
      const update: UserProfileUpdate = {
        ...(parsed.language !== undefined ? { language: parsed.language } : {}),
        ...(parsed.homeMandi !== undefined ? { homeMandi: parsed.homeMandi } : {}),
        ...(parsed.crops !== undefined ? { crops: parsed.crops } : {}),
      };
      const profile = await repo.updateProfile(user.uid, update);
      res.status(200).json({ profile });
    }),
  );

  return router;
}
