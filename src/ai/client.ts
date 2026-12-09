import { GoogleGenAI, type Schema } from '@google/genai';
import { ruleBasedAdvice } from '../analytics/rules.js';
import type { AdviceOutput, AdviceRequestInputs, AnalyticsSignals } from '../analytics/types.js';
import type { Env } from '../server/env.js';
import type { Logger } from '../server/logger.js';
import { parseIntentDeterministically } from './intentFallback.js';
import {
  ADVICE_SYSTEM_INSTRUCTION,
  INTENT_SYSTEM_INSTRUCTION,
  buildAdvicePrompt,
  buildIntentPrompt,
} from './prompts.js';
import { normalizeIntentConsistency, sanityCheck } from './sanity.js';
import {
  ADVICE_GEMINI_SCHEMA,
  INTENT_GEMINI_SCHEMA,
  adviceOutputZodSchema,
  voiceIntentZodSchema,
  type VoiceIntentOutput,
} from './schemas.js';

/**
 * Origin of a generated advice or intent response.
 */
export type ResponseSource = 'gemini' | 'rules-fallback';

/**
 * Advice payload returned by AiClient with provenance tag.
 */
export interface GeneratedAdvice extends AdviceOutput {
  source: ResponseSource;
}

/**
 * Voice intent payload returned by AiClient with provenance tag.
 */
export interface ExtractedIntent extends VoiceIntentOutput {
  source: ResponseSource;
}

/**
 * Contract for generating farmer advice and extracting voice intents.
 */
export interface AiClient {
  generateAdvice(
    signals: AnalyticsSignals,
    inputs: AdviceRequestInputs,
    lang: 'hi' | 'en',
  ): Promise<GeneratedAdvice>;
  extractIntent(transcript: string, preferredLanguage?: 'hi' | 'en'): Promise<ExtractedIntent>;
}

/**
 * Minimal SDK surface used by AiClient, enabling clean dependency injection and mocking.
 */
export interface GenAiModelRunner {
  generateJson(params: {
    model: string;
    systemInstruction: string;
    prompt: string;
    responseSchema: Schema;
    abortSignal: AbortSignal;
  }): Promise<string>;
}

/**
 * Options for instantiating the Gemini AI client wrapper.
 */
export interface AiClientOptions {
  env: Env;
  logger?: Logger;
  timeoutMs?: number;
  maxRetries?: number;
  runner?: GenAiModelRunner;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RETRIES = 1;

/**
 * Instantiates the official GoogleGenAI SDK client for Vertex AI or Gemini API mode.
 */
export function createGoogleGenAiInstance(env: Env): GoogleGenAI | null {
  if (env.AI_PROVIDER === 'vertex') {
    if (!env.GOOGLE_CLOUD_PROJECT) {
      return null;
    }
    return new GoogleGenAI({
      vertexai: true,
      project: env.GOOGLE_CLOUD_PROJECT,
      location: env.GOOGLE_CLOUD_LOCATION,
    });
  }
  if (!env.GEMINI_API_KEY) {
    return null;
  }
  return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
}

function createSdkRunner(sdkClient: GoogleGenAI): GenAiModelRunner {
  return {
    async generateJson(params) {
      const response = await sdkClient.models.generateContent({
        model: params.model,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
          temperature: 0.2,
          abortSignal: params.abortSignal,
        },
      });
      return response.text ?? '';
    },
  };
}

function buildIntentFallback(transcript: string, preferredLanguage?: 'hi' | 'en'): ExtractedIntent {
  return {
    ...parseIntentDeterministically(transcript, preferredLanguage),
    source: 'rules-fallback',
  };
}

async function runWithTimeout<T>(
  timeoutMs: number,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`AI request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation(controller.signal), timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

async function attemptStructuredCall<T>(params: {
  runner: GenAiModelRunner;
  model: string;
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
  timeoutMs: number;
  maxRetries: number;
  parseAndValidate: (rawText: string) => T;
  logger?: Logger;
  operationName: string;
}): Promise<T | null> {
  const totalAttempts = 1 + Math.max(0, params.maxRetries);
  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    try {
      const rawText = await runWithTimeout(params.timeoutMs, (abortSignal) =>
        params.runner.generateJson({
          model: params.model,
          systemInstruction: params.systemInstruction,
          prompt: params.prompt,
          responseSchema: params.responseSchema,
          abortSignal,
        }),
      );
      return params.parseAndValidate(rawText);
    } catch (err) {
      params.logger?.warn('ai_attempt_failed', {
        operation: params.operationName,
        attempt,
        totalAttempts,
        reason: err instanceof Error ? err.message : 'unknown_error',
      });
    }
  }
  return null;
}

function resolveRunner(options: AiClientOptions): GenAiModelRunner | null {
  if (options.runner) {
    return options.runner;
  }
  const sdk = createGoogleGenAiInstance(options.env);
  return sdk ? createSdkRunner(sdk) : null;
}

async function runAdviceGeneration(params: {
  runner: GenAiModelRunner | null;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  signals: AnalyticsSignals;
  inputs: AdviceRequestInputs;
  lang: 'hi' | 'en';
  env: Env;
  logger?: Logger;
}): Promise<GeneratedAdvice> {
  const { runner, signals, inputs, lang, env, logger } = params;
  if (!runner) {
    logger?.info('ai_fallback_no_credentials', {
      operation: 'generateAdvice',
      provider: env.AI_PROVIDER,
    });
    return { ...ruleBasedAdvice(signals, inputs), source: 'rules-fallback' };
  }
  const aiResult = await attemptStructuredCall<AdviceOutput>({
    runner,
    model: params.model,
    systemInstruction: ADVICE_SYSTEM_INSTRUCTION,
    prompt: buildAdvicePrompt(signals, inputs, lang),
    responseSchema: ADVICE_GEMINI_SCHEMA,
    timeoutMs: params.timeoutMs,
    maxRetries: params.maxRetries,
    operationName: 'generateAdvice',
    ...(logger ? { logger } : {}),
    parseAndValidate: (rawText) => {
      const parsed = JSON.parse(rawText) as unknown;
      const validated = adviceOutputZodSchema.parse(parsed);
      const check = sanityCheck(validated, signals, inputs);
      if (!check.valid) {
        throw new Error(`Sanity check rejected advice: ${check.reasons.join('; ')}`);
      }
      return validated;
    },
  });
  return aiResult
    ? { ...aiResult, source: 'gemini' }
    : { ...ruleBasedAdvice(signals, inputs), source: 'rules-fallback' };
}

async function runIntentExtraction(params: {
  runner: GenAiModelRunner | null;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  transcript: string;
  preferredLanguage?: 'hi' | 'en';
  env: Env;
  logger?: Logger;
}): Promise<ExtractedIntent> {
  const { runner, transcript, preferredLanguage, env, logger } = params;
  if (transcript.trim().length === 0) {
    return buildIntentFallback(transcript, preferredLanguage);
  }
  if (!runner) {
    logger?.info('ai_fallback_no_credentials', {
      operation: 'extractIntent',
      provider: env.AI_PROVIDER,
    });
    return buildIntentFallback(transcript, preferredLanguage);
  }
  const aiResult = await attemptStructuredCall<VoiceIntentOutput>({
    runner,
    model: params.model,
    systemInstruction: INTENT_SYSTEM_INSTRUCTION,
    prompt: buildIntentPrompt(transcript),
    responseSchema: INTENT_GEMINI_SCHEMA,
    timeoutMs: params.timeoutMs,
    maxRetries: params.maxRetries,
    operationName: 'extractIntent',
    ...(logger ? { logger } : {}),
    parseAndValidate: (rawText) => {
      const parsed = JSON.parse(rawText) as unknown;
      return normalizeIntentConsistency(voiceIntentZodSchema.parse(parsed));
    },
  });
  return aiResult
    ? { ...aiResult, source: 'gemini' }
    : buildIntentFallback(transcript, preferredLanguage);
}

/**
 * Creates the AI client supporting Vertex AI, Gemini API, strict schemas, retries, and fallback.
 */
export function createAiClient(options: AiClientOptions): AiClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const model = options.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const runner = resolveRunner(options);

  return {
    generateAdvice: (signals, inputs, lang) =>
      runAdviceGeneration({
        runner,
        model,
        timeoutMs,
        maxRetries,
        signals,
        inputs: { ...inputs, language: lang },
        lang,
        env: options.env,
        ...(options.logger ? { logger: options.logger } : {}),
      }),
    extractIntent: (transcript, preferredLanguage) =>
      runIntentExtraction({
        runner,
        model,
        timeoutMs,
        maxRetries,
        transcript,
        env: options.env,
        ...(preferredLanguage ? { preferredLanguage } : {}),
        ...(options.logger ? { logger: options.logger } : {}),
      }),
  };
}
