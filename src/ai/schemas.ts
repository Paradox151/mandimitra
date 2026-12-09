import { Type, type Schema } from '@google/genai';
import { z } from 'zod';
import {
  CROP_IDS,
  MANDI_IDS,
  type CropId,
  type MandiId,
  type StorageCapability,
} from '../analytics/cropConfig.js';
import type { AdviceOutput } from '../analytics/types.js';

const VERDICT_VALUES = ['SELL_NOW', 'HOLD', 'SELL_PARTIALLY'] as const;
const CONFIDENCE_VALUES = ['LOW', 'MEDIUM', 'HIGH'] as const;
const RISK_TYPE_VALUES = [
  'WEATHER',
  'PRICE_VOLATILITY',
  'STORAGE',
  'SPOILAGE',
  'MARKET_ARRIVALS',
  'DATA_QUALITY',
] as const;
const SEVERITY_VALUES = ['LOW', 'MEDIUM', 'HIGH'] as const;
const STORAGE_VALUES = ['NONE', 'UP_TO_1_WEEK', 'UP_TO_2_WEEKS', 'UP_TO_1_MONTH'] as const;
const LANGUAGE_VALUES = ['hi', 'en'] as const;

/**
 * Gemini responseSchema for structured sell-vs-hold advice (Section 6A).
 */
export const ADVICE_GEMINI_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: [
    'verdict',
    'hold_days',
    'sell_fraction_now',
    'confidence',
    'confidence_score',
    'expected_price_range_per_quintal',
    'expected_net_gain_inr',
    'reasoning',
    'risks',
    'best_selling_window',
    'summary_one_line',
    'voice_script',
  ],
  properties: {
    verdict: { type: Type.STRING, format: 'enum', enum: [...VERDICT_VALUES] },
    hold_days: { type: Type.INTEGER, minimum: 0, maximum: 30 },
    sell_fraction_now: { type: Type.NUMBER, minimum: 0, maximum: 1 },
    confidence: { type: Type.STRING, format: 'enum', enum: [...CONFIDENCE_VALUES] },
    confidence_score: { type: Type.NUMBER, minimum: 0, maximum: 100 },
    expected_price_range_per_quintal: {
      type: Type.OBJECT,
      required: ['low', 'high'],
      properties: {
        low: { type: Type.NUMBER, minimum: 0 },
        high: { type: Type.NUMBER, minimum: 0 },
      },
    },
    expected_net_gain_inr: { type: Type.NUMBER },
    reasoning: {
      type: Type.ARRAY,
      minItems: '3',
      maxItems: '5',
      items: { type: Type.STRING, maxLength: '160' },
    },
    risks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ['type', 'severity', 'message'],
        properties: {
          type: { type: Type.STRING, format: 'enum', enum: [...RISK_TYPE_VALUES] },
          severity: { type: Type.STRING, format: 'enum', enum: [...SEVERITY_VALUES] },
          message: { type: Type.STRING, maxLength: '200' },
        },
      },
    },
    best_selling_window: {
      type: Type.OBJECT,
      required: ['start_in_days', 'end_in_days'],
      properties: {
        start_in_days: { type: Type.INTEGER, minimum: 0, maximum: 30 },
        end_in_days: { type: Type.INTEGER, minimum: 0, maximum: 30 },
      },
    },
    summary_one_line: { type: Type.STRING, maxLength: '120' },
    voice_script: { type: Type.STRING, maxLength: '350' },
  },
};

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
}

/**
 * Zod validator mirroring ADVICE_GEMINI_SCHEMA.
 */
export const adviceOutputZodSchema: z.ZodType<AdviceOutput> = z.object({
  verdict: z.enum(VERDICT_VALUES),
  hold_days: z.number().int().min(0).max(30),
  sell_fraction_now: z.number().min(0).max(1),
  confidence: z.enum(CONFIDENCE_VALUES),
  confidence_score: z.number().min(0).max(100),
  expected_price_range_per_quintal: z.object({
    low: z.number().nonnegative(),
    high: z.number().nonnegative(),
  }),
  expected_net_gain_inr: z.number().finite(),
  reasoning: z.array(z.string().trim().min(1).max(160)).min(3).max(5),
  risks: z.array(
    z.object({
      type: z.enum(RISK_TYPE_VALUES),
      severity: z.enum(SEVERITY_VALUES),
      message: z.string().trim().min(1).max(200),
    }),
  ),
  best_selling_window: z.object({
    start_in_days: z.number().int().min(0).max(30),
    end_in_days: z.number().int().min(0).max(30),
  }),
  summary_one_line: z.string().trim().min(1).max(120),
  voice_script: z
    .string()
    .trim()
    .min(1)
    .refine((value) => countWords(value) <= 45, {
      message: 'voice_script must be at most 45 words',
    }),
});

/**
 * Gemini responseSchema for voice transcript intent extraction (Section 6B).
 */
export const INTENT_GEMINI_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: [
    'understood',
    'crop',
    'mandi',
    'quantity_quintals',
    'storage',
    'language',
    'clarification_question',
  ],
  properties: {
    understood: { type: Type.BOOLEAN },
    crop: {
      type: Type.STRING,
      format: 'enum',
      enum: [...CROP_IDS],
      nullable: true,
    },
    mandi: {
      type: Type.STRING,
      format: 'enum',
      enum: [...MANDI_IDS],
      nullable: true,
    },
    quantity_quintals: {
      type: Type.NUMBER,
      minimum: 1,
      maximum: 1000,
      nullable: true,
    },
    storage: {
      type: Type.STRING,
      format: 'enum',
      enum: [...STORAGE_VALUES],
      nullable: true,
    },
    language: {
      type: Type.STRING,
      format: 'enum',
      enum: [...LANGUAGE_VALUES],
    },
    clarification_question: {
      type: Type.STRING,
      maxLength: '180',
      nullable: true,
    },
  },
};

/**
 * Structured voice intent output extracted from a farmer's speech transcript.
 */
export interface VoiceIntentOutput {
  understood: boolean;
  crop: CropId | null;
  mandi: MandiId | null;
  quantity_quintals: number | null;
  storage: StorageCapability | null;
  language: 'hi' | 'en';
  clarification_question: string | null;
}

const cropEnum = z.enum(CROP_IDS as [CropId, ...CropId[]]);
const mandiEnum = z.enum(MANDI_IDS as [MandiId, ...MandiId[]]);

/**
 * Zod validator mirroring INTENT_GEMINI_SCHEMA.
 */
export const voiceIntentZodSchema: z.ZodType<VoiceIntentOutput> = z.object({
  understood: z.boolean(),
  crop: cropEnum.nullable(),
  mandi: mandiEnum.nullable(),
  quantity_quintals: z.number().min(1).max(1000).nullable(),
  storage: z.enum(STORAGE_VALUES).nullable(),
  language: z.enum(LANGUAGE_VALUES),
  clarification_question: z.string().trim().min(1).max(180).nullable(),
});
