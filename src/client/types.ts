/**
 * Supported crop identifier matching backend CropId.
 */
export type CropId =
  'onion' | 'tomato' | 'potato' | 'wheat' | 'soybean' | 'paddy' | 'maize' | 'chana';

/**
 * Supported mandi identifier matching backend MandiId.
 */
export type MandiId = 'durg' | 'raipur' | 'rajnandgaon' | 'bilaspur' | 'raigarh';

/**
 * Supported storage capability matching backend StorageCapability.
 */
export type StorageCapability = 'NONE' | 'UP_TO_1_WEEK' | 'UP_TO_2_WEEKS' | 'UP_TO_1_MONTH';

/**
 * Payload returned by GET /api/meta.
 */
export interface MetaResponse {
  crops: Array<{
    id: CropId;
    nameEn: string;
    nameHi: string;
    perishable: boolean;
    maxRecommendedHoldDays: number;
    storageCostPerQuintalPerDay: number;
    spoilageRatePercentPerDay: number;
  }>;
  mandis: Array<{
    id: MandiId;
    nameEn: string;
    nameHi: string;
    coordinates: { lat: number; lon: number };
  }>;
  storageOptions: Array<{
    id: StorageCapability;
    maxDays: number;
  }>;
  languages: Array<'hi' | 'en'>;
  assumptions: {
    transportCostPerKmPerQuintal: number;
    dataLabel: string;
  };
}

/**
 * Payload returned by POST /api/intent.
 */
export interface IntentResponse {
  understood: boolean;
  crop: CropId | null;
  mandi: MandiId | null;
  quantity_quintals: number | null;
  storage: StorageCapability | null;
  language: 'hi' | 'en';
  clarification_question: string | null;
  source: 'gemini' | 'rules-fallback';
}

/**
 * Payload sent to POST /api/advice.
 */
export interface AdviceRequestPayload {
  crop: CropId;
  mandi: MandiId;
  quantity_quintals: number;
  storage: StorageCapability;
  language: 'hi' | 'en';
}

/**
 * Hold economics breakdown returned by POST /api/advice.
 */
export interface HoldEconomicsEntry {
  holdDays: number;
  projectedPricePerQuintal: number;
  grossPriceGainPerQuintal: number;
  grossGainInr: number;
  storageCostInr: number;
  spoilageLossInr: number;
  netGainInr: number;
  netGainPerQuintal: number;
}

/**
 * Daily forecast point returned by POST /api/advice.
 */
export interface ForecastChartPoint {
  day: number;
  date: string;
  predictedPrice: number;
  lowPrice: number;
  highPrice: number;
}

/**
 * Payload returned by POST /api/advice.
 */
export interface AdviceResponse {
  request: {
    crop: CropId;
    mandi: MandiId;
    quantityQuintals: number;
    storage: StorageCapability;
    language: 'hi' | 'en';
  };
  advice: {
    verdict: 'SELL_NOW' | 'HOLD' | 'SELL_PARTIALLY';
    hold_days: number;
    sell_fraction_now: number;
    confidence: 'LOW' | 'MEDIUM' | 'HIGH';
    confidence_score: number;
    expected_price_range_per_quintal: { low: number; high: number };
    expected_net_gain_inr: number;
    reasoning: string[];
    risks: Array<{
      type:
        | 'WEATHER'
        | 'PRICE_VOLATILITY'
        | 'STORAGE'
        | 'SPOILAGE'
        | 'MARKET_ARRIVALS'
        | 'DATA_QUALITY';
      severity: 'LOW' | 'MEDIUM' | 'HIGH';
      message: string;
    }>;
    best_selling_window: { start_in_days: number; end_in_days: number };
    summary_one_line: string;
    voice_script: string;
    source: 'gemini' | 'rules-fallback';
  };
  economics: {
    recommended: HoldEconomicsEntry;
    bestUnconstrained: HoldEconomicsEntry;
    assumptions: {
      storageCostPerQuintalPerDay: number;
      spoilageRatePercentPerDay: number;
      transportCostPerKmPerQuintal: number;
    };
  };
  data_summary: {
    currentPricePerQuintal: number;
    movingAvg4Week: number | null;
    movingAvg12Week: number | null;
    trendSlopePerWeek: number;
    trendRSquared: number;
    seasonalityIndex: number;
    volatilityPercent: number;
    anomalyCount: number;
    arrivalPressure: {
      ratio: number;
      recentAverage: number;
      baselineAverage: number;
      pressure: 'HIGH' | 'NORMAL' | 'LOW';
      priceBias: 'DOWNWARD' | 'NEUTRAL' | 'UPWARD';
    };
    weatherAvailable: boolean;
    weatherRisk: {
      score: number;
      flags: string[];
      heavyRainDays?: number;
      heatWaveDays?: number;
      highHumidityDays?: number;
      spoilageAlert: boolean;
    };
    dataQuality: 'LOW' | 'MEDIUM' | 'HIGH';
  };
  chart: {
    historical: Array<{ date: string; price: number }>;
    forecast: ForecastChartPoint[];
    recommendedSellDay: number;
  };
  mandi_comparison: Array<{
    mandi: MandiId;
    nameEn: string;
    nameHi: string;
    pricePerQuintal: number;
    distanceKm: number;
    transportCostPerQuintal: number;
    netPricePerQuintal: number;
    arrivalsQuintals?: number;
    latestDate?: string;
  }>;
  meta: {
    source: 'gemini' | 'rules-fallback';
    cached: boolean;
    weatherAvailable: boolean;
    dataLabel: string;
    generatedAt: string;
    historySaved?: boolean;
    historyId?: string;
  };
}

/**
 * Public Firebase web configuration returned by GET /api/config.
 */
export interface FirebaseConfigResponse {
  firebaseConfigured: boolean;
  firebase: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    appId: string;
  } | null;
}

/**
 * Authenticated user session summary on the client.
 */
export interface AuthSessionUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  isAnonymous: boolean;
}

/**
 * Saved advice record returned by GET /api/history and POST /api/history.
 */
export interface SavedAdviceRecord {
  id: string;
  uid: string;
  crop: CropId;
  mandi: MandiId;
  quantityQuintals: number;
  storage: StorageCapability;
  language: 'hi' | 'en';
  verdict: 'SELL_NOW' | 'HOLD' | 'SELL_PARTIALLY';
  holdDays: number;
  sellFractionNow: number;
  expectedNetGainInr: number;
  expectedPriceRangePerQuintal: { low: number; high: number };
  summaryOneLine: string;
  reasoning: string[];
  dataQuality: 'LOW' | 'MEDIUM' | 'HIGH';
  weatherAvailable: boolean;
  source: 'gemini' | 'rules-fallback';
  dataLabel: string;
  createdAt: string;
}

/**
 * User preferences stored in Firestore via GET/PUT /api/profile.
 */
export interface UserProfile {
  uid: string;
  language: 'hi' | 'en';
  homeMandi?: MandiId;
  crops?: CropId[];
  updatedAt: string;
}

/**
 * Payload sent to PUT /api/profile.
 */
export interface UserProfileUpdate {
  language?: 'hi' | 'en';
  homeMandi?: MandiId | null;
  crops?: CropId[];
}
