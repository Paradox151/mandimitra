import { Router } from 'express';
import { z } from 'zod';
import { CROP_IDS, MANDI_IDS, type CropId, type MandiId } from '../../analytics/cropConfig.js';
import type { HistoryRepository, UserProfileUpdate } from '../../services/history.js';
import { getAuthUser } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { asyncHandler, parseBody } from '../middleware/validate.js';

const profileUpdateSchema = z.object({
  language: z.enum(['hi', 'en']).optional(),
  homeMandi: z
    .enum(MANDI_IDS as [MandiId, ...MandiId[]])
    .nullable()
    .optional(),
  crops: z
    .array(z.enum(CROP_IDS as [CropId, ...CropId[]]))
    .max(8)
    .optional(),
});

function requireRepo(historyRepo: HistoryRepository | null): HistoryRepository {
  if (!historyRepo) {
    throw new AppError(
      503,
      'HISTORY_UNAVAILABLE',
      'Firestore profile storage is not configured on this server.',
    );
  }
  return historyRepo;
}

/**
 * Creates GET/PUT /api/profile routes scoped to the authenticated user's UID.
 */
export function createProfileRouter(deps: { historyRepo: HistoryRepository | null }): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const user = getAuthUser(res);
      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
      }
      const repo = requireRepo(deps.historyRepo);
      const profile = await repo.getProfile(user.uid);
      res.status(200).json({ profile });
    }),
  );

  router.put(
    '/',
    asyncHandler(async (req, res) => {
      const user = getAuthUser(res);
      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
      }
      const repo = requireRepo(deps.historyRepo);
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
