import { Router } from 'express';
import { z } from 'zod';
import type { HistoryRepository } from '../../services/history.js';
import { requireAuthUser } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  asyncHandler,
  cropIdEnumSchema,
  languageEnumSchema,
  mandiIdEnumSchema,
  parseBody,
  requireHistoryRepository,
  storageCapabilityEnumSchema,
} from '../middleware/validate.js';

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).optional().default(25),
});

const adviceIdParamSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/, 'Invalid history record id'),
});

const saveHistorySchema = z.object({
  crop: cropIdEnumSchema,
  mandi: mandiIdEnumSchema,
  quantityQuintals: z.number().finite().min(1).max(1000),
  storage: storageCapabilityEnumSchema,
  language: languageEnumSchema,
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

/**
 * Creates GET/POST/DELETE /api/history routes scoped to the authenticated user's UID.
 */
export function createHistoryRouter(deps: { historyRepo: HistoryRepository | null }): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const user = requireAuthUser(res);
      const repo = requireHistoryRepository(deps.historyRepo, 'saved advice history');
      const query = parseBody(listQuerySchema, req.query);
      const items = await repo.listAdvice(user.uid, query.limit);
      res.status(200).json({ items });
    }),
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const user = requireAuthUser(res);
      const repo = requireHistoryRepository(deps.historyRepo, 'saved advice history');
      const body = parseBody(saveHistorySchema, req.body);
      const item = await repo.saveAdvice(user.uid, body);
      res.status(201).json({ item });
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const user = requireAuthUser(res);
      const repo = requireHistoryRepository(deps.historyRepo, 'saved advice history');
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
