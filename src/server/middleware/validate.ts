import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { CROP_IDS, MANDI_IDS, type CropId, type MandiId } from '../../analytics/cropConfig.js';
import type { HistoryRepository } from '../../services/history.js';
import { AppError } from './errorHandler.js';

/**
 * Shared Zod enum schema for supported crop identifiers.
 */
export const cropIdEnumSchema = z.enum(CROP_IDS as [CropId, ...CropId[]]);

/**
 * Shared Zod enum schema for supported mandi identifiers.
 */
export const mandiIdEnumSchema = z.enum(MANDI_IDS as [MandiId, ...MandiId[]]);

/**
 * Shared Zod enum schema for storage capabilities.
 */
export const storageCapabilityEnumSchema = z.enum([
  'NONE',
  'UP_TO_1_WEEK',
  'UP_TO_2_WEEKS',
  'UP_TO_1_MONTH',
]);

/**
 * Shared Zod enum schema for supported UI languages.
 */
export const languageEnumSchema = z.enum(['hi', 'en']);

/**
 * Ensures Firestore HistoryRepository is configured before accessing user data.
 */
export function requireHistoryRepository(
  historyRepo: HistoryRepository | null,
  resourceLabel = 'history',
): HistoryRepository {
  if (!historyRepo) {
    throw new AppError(
      503,
      'HISTORY_UNAVAILABLE',
      `Firestore ${resourceLabel} storage is not configured on this server.`,
    );
  }
  return historyRepo;
}

/**
 * Wraps an async Express route handler so rejected promises reach the error middleware.
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

/**
 * Parses and validates a request body using a Zod schema, stripping unknown fields.
 */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  return schema.parse(body ?? {});
}
