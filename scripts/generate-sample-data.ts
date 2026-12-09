import fs from 'node:fs';
import path from 'node:path';
import {
  CROP_IDS,
  CROPS,
  MANDI_IDS,
  MANDIS,
  type CropId,
  type MandiId,
} from '../src/analytics/cropConfig.js';
import { getWeekOfYear } from '../src/analytics/statistics.js';

const WEEKS_COUNT = 156;
const END_DATE_ISO = '2026-12-07';

/**
 * Seeded Mulberry32 deterministic pseudo-random number generator in [0, 1).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildWeeklyDates(endDateIso: string, weeks: number): string[] {
  const endDate = new Date(`${endDateIso}T00:00:00Z`);
  const dates: string[] = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const d = new Date(endDate);
    d.setUTCDate(endDate.getUTCDate() - i * 7);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

function computeSeriesRow(params: {
  date: string;
  weekIndex: number;
  cropId: CropId;
  mandiId: MandiId;
  rng: () => number;
}): string {
  const { date, weekIndex, cropId, mandiId, rng } = params;
  const crop = CROPS[cropId];
  const mandi = MANDIS[mandiId];
  const weekOfYear = getWeekOfYear(date);

  const seasonalPhase = ((weekOfYear - crop.peakWeekOfYear) / 52) * Math.PI * 2;
  const seasonalFactor = 1 + crop.seasonalAmplitude * Math.cos(seasonalPhase);
  const annualTrendFactor = 1 + (weekIndex / WEEKS_COUNT) * 0.14;
  const isSupplyShock = rng() < 0.035;
  const shockPriceFactor = isSupplyShock ? 1.18 + rng() * 0.18 : 1;
  const shockArrivalFactor = isSupplyShock ? 0.55 + rng() * 0.2 : 1;
  const priceNoise = 1 + (rng() - 0.5) * (crop.perishable ? 0.12 : 0.05);

  const rawPrice =
    crop.basePricePerQuintal *
    mandi.priceBasisFactor *
    seasonalFactor *
    annualTrendFactor *
    shockPriceFactor *
    priceNoise;
  const modalPrice = Math.max(400, Math.round(rawPrice / 5) * 5);

  const arrivalSeasonal = 1 - crop.seasonalAmplitude * 0.65 * Math.cos(seasonalPhase);
  const arrivalNoise = 0.88 + rng() * 0.24;
  const rawArrivals =
    crop.baseArrivalsQuintals *
    (0.85 + (mandi.priceBasisFactor - 0.95) * 2) *
    arrivalSeasonal *
    shockArrivalFactor *
    arrivalNoise;
  const arrivals = Math.max(100, Math.round(rawArrivals / 10) * 10);

  return `${date},${mandiId},${cropId},${modalPrice},${arrivals}`;
}

/**
 * Generates deterministic 3-year weekly sample mandi price CSV content.
 */
export function generateSamplePricesCsv(seed = 20261209): string {
  const rng = createSeededRng(seed);
  const dates = buildWeeklyDates(END_DATE_ISO, WEEKS_COUNT);
  const lines: string[] = ['date,mandi,crop,modal_price_per_quintal,arrivals_quintals'];

  for (const cropId of CROP_IDS) {
    for (const mandiId of MANDI_IDS) {
      for (let weekIndex = 0; weekIndex < dates.length; weekIndex += 1) {
        const date = dates[weekIndex];
        if (!date) {
          continue;
        }
        lines.push(computeSeriesRow({ date, weekIndex, cropId, mandiId, rng }));
      }
    }
  }
  return `${lines.join('\n')}\n`;
}

function writeSampleCsvToDisk(): void {
  const targetPath = path.resolve(process.cwd(), 'data', 'prices.csv');
  const csv = generateSamplePricesCsv();
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, csv, 'utf8');
  const bytes = Buffer.byteLength(csv, 'utf8');
  process.stdout.write(`Generated ${targetPath} (${bytes} bytes)\n`);
}

if (
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('generate-sample-data.ts')
) {
  writeSampleCsvToDisk();
}
