import { Router } from 'express';
import {
  CROP_IDS,
  CROPS,
  MANDI_IDS,
  MANDIS,
  STORAGE_MAX_DAYS,
  TRANSPORT_COST_PER_KM_PER_QUINTAL,
  type StorageCapability,
} from '../../analytics/cropConfig.js';

const STORAGE_ORDER: readonly StorageCapability[] = [
  'NONE',
  'UP_TO_1_WEEK',
  'UP_TO_2_WEEKS',
  'UP_TO_1_MONTH',
];

function buildMetaPayload(): Record<string, unknown> {
  return {
    crops: CROP_IDS.map((id) => {
      const crop = CROPS[id];
      return {
        id: crop.id,
        nameEn: crop.nameEn,
        nameHi: crop.nameHi,
        perishable: crop.perishable,
        maxRecommendedHoldDays: crop.maxRecommendedHoldDays,
        storageCostPerQuintalPerDay: crop.storageCostPerQuintalPerDay,
        spoilageRatePercentPerDay: crop.spoilageRatePercentPerDay,
      };
    }),
    mandis: MANDI_IDS.map((id) => {
      const mandi = MANDIS[id];
      return {
        id: mandi.id,
        nameEn: mandi.nameEn,
        nameHi: mandi.nameHi,
        coordinates: mandi.coordinates,
      };
    }),
    storageOptions: STORAGE_ORDER.map((id) => ({ id, maxDays: STORAGE_MAX_DAYS[id] })),
    languages: ['hi', 'en'],
    assumptions: {
      transportCostPerKmPerQuintal: TRANSPORT_COST_PER_KM_PER_QUINTAL,
      dataLabel: 'Sample data for demonstration',
    },
  };
}

/**
 * Creates the GET /api/meta router serving crops, mandis, storage options, and assumptions.
 */
export function createMetaRouter(): Router {
  const router = Router();
  const payload = buildMetaPayload();

  router.get('/', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).json(payload);
  });

  return router;
}
