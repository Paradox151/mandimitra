import { Router } from 'express';
import { z } from 'zod';
import { CROP_IDS, MANDI_IDS, type CropId, type MandiId } from '../../analytics/cropConfig.js';
import type { HistoryRepository } from '../../services/history.js';
import { getAuthUser } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { asyncHandler, parseBody } from '../middleware/validate.js';

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).optional().default(25),
});

const adviceIdParamSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/, 'Invalid history record id'),
});

const saveHistorySchema = z.object({
  crop: z.enum(CROP_IDS as [CropId, ...CropId[]]),
  mandi: z.enum(MANDI_IDS as [MandiId, ...MandiId[]]),
  quantityQuintals: z.number().finite().min(1).max(1000),
  storage: z.enum(['NONE', 'UP_TO_1_WEEK', 'UP_TO_2_WEEKS', 'UP_TO_1_MONTH']),
  language: z.enum(['hi', 'en']),
  verdict: z.enum(['SELL_NOW', 'HOLD', 'SELL_PARTIALLY']),
  holdDays: z.number().int().min(0).max(30),
  sellFractionNow: z.number().min(0).max(1),
  expectedNetGainInr: z.number().finite(),
  expectedPriceRangePerQuintal: z.object({
    low: z.number().finite().nonnegative(),
    high: z.number().finite().nonnegative(),
  }),
  summaryOneLine: z.string().trim().min(1).max(200),
  reasoning: z.array(z.string().trim().min(1).max(240)).min(1).max(8),
  dataQuality: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  weatherAvailable: z.boolean(),
  source: z.enum(['gemini', 'rules-fallback']),
  dataLabel: z.string().trim().min(1).max(120),
});

function requireHistoryRepo(historyRepo: HistoryRepository | null): HistoryRepository {
  if (!historyRepo) {
    throw new AppError(
      503,
      'HISTORY_UNAVAILABLE',
      'Firestore history storage is not configured on this server.',
    );
  }
  return historyRepo;
}

/**
 * Creates GET/POST/DELETE /api/history routes scoped to the authenticated user's UID.
 */
export function createHistoryRouter(deps: { historyRepo: HistoryRepository | null }): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const user = getAuthUser(res);
      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
      }
      const repo = requireHistoryRepo(deps.historyRepo);
      const query = parseBody(listQuerySchema, req.query);
      const items = await repo.listAdvice(user.uid, query.limit);
      res.status(200).json({ items });
    }),
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const user = getAuthUser(res);
      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
      }
      const repo = requireHistoryRepo(deps.historyRepo);
      const body = parseBody(saveHistorySchema, req.body);
      const item = await repo.saveAdvice(user.uid, body);
      res.status(201).json({ item });
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const user = getAuthUser(res);
      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
      }
      const repo = requireHistoryRepo(deps.historyRepo);
      const { id } = parseBody(adviceIdParamSchema, req.params);
      const deleted = await repo.deleteAdvice(user.uid, id);
      if (!deleted) {
        throw new AppError(404, 'HISTORY_NOT_FOUND', 'Advice record not found.');
      }
      res.status(200).json({ deleted: true, id });
    }),
  );

  return router;
}
