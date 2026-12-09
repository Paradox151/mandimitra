/**
 * Supported crop identifiers.
 */
export type CropId =
  'onion' | 'tomato' | 'potato' | 'wheat' | 'soybean' | 'paddy' | 'maize' | 'chana';

/**
 * Supported Chhattisgarh mandi identifiers.
 */
export type MandiId = 'durg' | 'raipur' | 'rajnandgaon' | 'bilaspur' | 'raigarh';

/**
 * Farmer's short-term storage capability.
 */
export type StorageCapability = 'NONE' | 'UP_TO_1_WEEK' | 'UP_TO_2_WEEKS' | 'UP_TO_1_MONTH';

/**
 * Geographic coordinates for weather lookup and mandi distance estimation.
 */
export interface Coordinates {
  lat: number;
  lon: number;
}

/**
 * Crop metadata and explicit economic/agronomic modeling assumptions.
 */
export interface CropConfig {
  id: CropId;
  nameEn: string;
  nameHi: string;
  aliases: readonly string[];
  perishable: boolean;
  storageCostPerQuintalPerDay: number;
  spoilageRatePercentPerDay: number;
  weatherShockMultiplier: number;
  maxRecommendedHoldDays: number;
  basePricePerQuintal: number;
  baseArrivalsQuintals: number;
  peakWeekOfYear: number;
  seasonalAmplitude: number;
}

/**
 * Mandi metadata and coordinates.
 */
export interface MandiConfig {
  id: MandiId;
  nameEn: string;
  nameHi: string;
  aliases: readonly string[];
  coordinates: Coordinates;
  priceBasisFactor: number;
}

/**
 * Explicit assumption: estimated road transport cost in INR per km per quintal.
 * Used for nearby mandi net-price comparisons and documented on the Methodology page.
 */
export const TRANSPORT_COST_PER_KM_PER_QUINTAL = 0.5;

/**
 * Explicit assumption: road distance multiplier over great-circle haversine distance.
 */
export const ROAD_DETOUR_FACTOR = 1.2;

/**
 * Maximum hold days allowed per farmer storage capability.
 */
export const STORAGE_MAX_DAYS: Record<StorageCapability, number> = {
  NONE: 0,
  UP_TO_1_WEEK: 7,
  UP_TO_2_WEEKS: 14,
  UP_TO_1_MONTH: 30,
};

/**
 * Supported crops with documented storage, spoilage, and weather sensitivity assumptions.
 */
export const CROPS: Record<CropId, CropConfig> = {
  onion: {
    id: 'onion',
    nameEn: 'Onion',
    nameHi: 'प्याज़',
    aliases: ['onion', 'pyaz', 'pyaaz', 'kanda', 'प्याज़', 'प्याज', 'कांदा'],
    perishable: true,
    storageCostPerQuintalPerDay: 3.5,
    spoilageRatePercentPerDay: 0.35,
    weatherShockMultiplier: 0.04,
    maxRecommendedHoldDays: 15,
    basePricePerQuintal: 2200,
    baseArrivalsQuintals: 1800,
    peakWeekOfYear: 42,
    seasonalAmplitude: 0.28,
  },
  tomato: {
    id: 'tomato',
    nameEn: 'Tomato',
    nameHi: 'टमाटर',
    aliases: ['tomato', 'tamatar', 'टमाटर'],
    perishable: true,
    storageCostPerQuintalPerDay: 8.0,
    spoilageRatePercentPerDay: 2.5,
    weatherShockMultiplier: 0.05,
    maxRecommendedHoldDays: 5,
    basePricePerQuintal: 1900,
    baseArrivalsQuintals: 1400,
    peakWeekOfYear: 30,
    seasonalAmplitude: 0.38,
  },
  potato: {
    id: 'potato',
    nameEn: 'Potato',
    nameHi: 'आलू',
    aliases: ['potato', 'aaloo', 'aloo', 'alu', 'आलू', 'आलु'],
    perishable: true,
    storageCostPerQuintalPerDay: 4.0,
    spoilageRatePercentPerDay: 0.45,
    weatherShockMultiplier: 0.03,
    maxRecommendedHoldDays: 14,
    basePricePerQuintal: 1650,
    baseArrivalsQuintals: 2200,
    peakWeekOfYear: 40,
    seasonalAmplitude: 0.22,
  },
  wheat: {
    id: 'wheat',
    nameEn: 'Wheat',
    nameHi: 'गेहूँ',
    aliases: ['wheat', 'gehu', 'gehun', 'गेहूँ', 'गेहूं'],
    perishable: false,
    storageCostPerQuintalPerDay: 1.5,
    spoilageRatePercentPerDay: 0.05,
    weatherShockMultiplier: 0.015,
    maxRecommendedHoldDays: 21,
    basePricePerQuintal: 2450,
    baseArrivalsQuintals: 2600,
    peakWeekOfYear: 4,
    seasonalAmplitude: 0.1,
  },
  soybean: {
    id: 'soybean',
    nameEn: 'Soybean',
    nameHi: 'सोयाबीन',
    aliases: ['soybean', 'soya', 'soyabean', 'सोयाबीन'],
    perishable: false,
    storageCostPerQuintalPerDay: 2.0,
    spoilageRatePercentPerDay: 0.06,
    weatherShockMultiplier: 0.02,
    maxRecommendedHoldDays: 21,
    basePricePerQuintal: 4550,
    baseArrivalsQuintals: 1500,
    peakWeekOfYear: 26,
    seasonalAmplitude: 0.14,
  },
  paddy: {
    id: 'paddy',
    nameEn: 'Paddy',
    nameHi: 'धान',
    aliases: ['paddy', 'dhan', 'dhaan', 'rice', 'धान', 'चावल'],
    perishable: false,
    storageCostPerQuintalPerDay: 1.5,
    spoilageRatePercentPerDay: 0.05,
    weatherShockMultiplier: 0.015,
    maxRecommendedHoldDays: 21,
    basePricePerQuintal: 2250,
    baseArrivalsQuintals: 3400,
    peakWeekOfYear: 36,
    seasonalAmplitude: 0.11,
  },
  maize: {
    id: 'maize',
    nameEn: 'Maize',
    nameHi: 'मक्का',
    aliases: ['maize', 'makka', 'corn', 'bhutta', 'मक्का', 'भुट्टा'],
    perishable: false,
    storageCostPerQuintalPerDay: 1.6,
    spoilageRatePercentPerDay: 0.07,
    weatherShockMultiplier: 0.02,
    maxRecommendedHoldDays: 21,
    basePricePerQuintal: 2100,
    baseArrivalsQuintals: 1300,
    peakWeekOfYear: 28,
    seasonalAmplitude: 0.13,
  },
  chana: {
    id: 'chana',
    nameEn: 'Chana',
    nameHi: 'चना',
    aliases: ['chana', 'gram', 'chickpea', 'चना'],
    perishable: false,
    storageCostPerQuintalPerDay: 1.8,
    spoilageRatePercentPerDay: 0.05,
    weatherShockMultiplier: 0.015,
    maxRecommendedHoldDays: 21,
    basePricePerQuintal: 5400,
    baseArrivalsQuintals: 1100,
    peakWeekOfYear: 46,
    seasonalAmplitude: 0.12,
  },
};

/**
 * Supported Chhattisgarh mandis with coordinates and local price basis multipliers.
 */
export const MANDIS: Record<MandiId, MandiConfig> = {
  durg: {
    id: 'durg',
    nameEn: 'Durg (Bhilai-Durg)',
    nameHi: 'दुर्ग (भिलाई-दुर्ग)',
    aliases: ['durg', 'bhilai', 'bhilai-durg', 'durg (bhilai-durg)', 'दुर्ग', 'भिलाई'],
    coordinates: { lat: 21.1904, lon: 81.2849 },
    priceBasisFactor: 1.0,
  },
  raipur: {
    id: 'raipur',
    nameEn: 'Raipur',
    nameHi: 'रायपुर',
    aliases: ['raipur', 'रायपुर'],
    coordinates: { lat: 21.2514, lon: 81.6296 },
    priceBasisFactor: 1.03,
  },
  rajnandgaon: {
    id: 'rajnandgaon',
    nameEn: 'Rajnandgaon',
    nameHi: 'राजनांदगांव',
    aliases: ['rajnandgaon', 'राजनांदगांव', 'राजनांदगाँव'],
    coordinates: { lat: 21.0972, lon: 81.0289 },
    priceBasisFactor: 0.97,
  },
  bilaspur: {
    id: 'bilaspur',
    nameEn: 'Bilaspur',
    nameHi: 'बिलासपुर',
    aliases: ['bilaspur', 'बिलासपुर'],
    coordinates: { lat: 22.0797, lon: 82.1409 },
    priceBasisFactor: 1.01,
  },
  raigarh: {
    id: 'raigarh',
    nameEn: 'Raigarh',
    nameHi: 'रायगढ़',
    aliases: ['raigarh', 'रायगढ़', 'रायगढ'],
    coordinates: { lat: 21.8974, lon: 83.395 },
    priceBasisFactor: 0.99,
  },
};

/**
 * Ordered list of all supported crop IDs.
 */
export const CROP_IDS: readonly CropId[] = Object.keys(CROPS) as CropId[];

/**
 * Ordered list of all supported mandi IDs.
 */
export const MANDI_IDS: readonly MandiId[] = Object.keys(MANDIS) as MandiId[];

/**
 * Normalizes a crop ID, English name, Hindi name, or alias to a canonical CropId.
 */
export function normalizeCropId(raw: string): CropId | null {
  const cleaned = raw.trim().toLowerCase();
  for (const id of CROP_IDS) {
    const config = CROPS[id];
    if (
      id === cleaned ||
      config.nameEn.toLowerCase() === cleaned ||
      config.nameHi === raw.trim() ||
      config.aliases.some((alias) => alias.toLowerCase() === cleaned)
    ) {
      return id;
    }
  }
  return null;
}

/**
 * Normalizes a mandi ID, display name, Hindi name, or alias to a canonical MandiId.
 */
export function normalizeMandiId(raw: string): MandiId | null {
  const cleaned = raw.trim().toLowerCase();
  for (const id of MANDI_IDS) {
    const config = MANDIS[id];
    if (
      id === cleaned ||
      config.nameEn.toLowerCase() === cleaned ||
      config.nameHi === raw.trim() ||
      config.aliases.some((alias) => alias.toLowerCase() === cleaned)
    ) {
      return id;
    }
  }
  return null;
}

/**
 * Estimates road distance in km between two coordinates using Haversine plus road detour factor.
 */
export function estimateRoadDistanceKm(from: Coordinates, to: Coordinates): number {
  if (from.lat === to.lat && from.lon === to.lon) {
    return 0;
  }
  const earthRadiusKm = 6371;
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLon = toRad(to.lon - from.lon);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(earthRadiusKm * c * ROAD_DETOUR_FACTOR);
}
