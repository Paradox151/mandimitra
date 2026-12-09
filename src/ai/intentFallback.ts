import {
  CROP_IDS,
  CROPS,
  MANDI_IDS,
  MANDIS,
  type CropId,
  type MandiId,
  type StorageCapability,
} from '../analytics/cropConfig.js';
import { normalizeIntentConsistency } from './sanity.js';
import type { VoiceIntentOutput } from './schemas.js';

const HINGLISH_MARKERS =
  /\b(mere|paas|kuntal|kvintal|bechun|rukun|aaj|kal|bhav|mandi|mein|hai|hafte|mahine|pyaz|pyaaz|tamatar|aloo|aaloo|gehu|dhan|makka|chana|soyabean)\b/i;

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

const HINDI_NUMBER_WORDS: Record<string, number> = {
  एक: 1,
  दो: 2,
  तीन: 3,
  चार: 4,
  पांच: 5,
  पाँच: 5,
  दस: 10,
  पंद्रह: 15,
  बीस: 20,
  पच्चीस: 25,
  तीस: 30,
  चालीस: 40,
  पचास: 50,
  सौ: 100,
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeDigits(text: string): string {
  let out = text.replace(/[०-९]/g, (ch) => DEVANAGARI_DIGITS[ch] ?? ch);
  for (const [word, num] of Object.entries(HINDI_NUMBER_WORDS)) {
    const pattern = new RegExp(`(^|[\\s,।?!.])${escapeRegex(word)}(?=[\\s,।?!.])`, 'g');
    out = out.replace(pattern, `$1${num}`);
  }
  return out;
}

function hasAliasMatch(text: string, alias: string, allowEnglishPlural: boolean): boolean {
  const escaped = escapeRegex(alias.trim());
  if (!escaped) {
    return false;
  }
  const isAscii = /^[a-z0-9\s-]+$/i.test(alias);
  if (isAscii) {
    const pluralSuffix = allowEnglishPlural ? '(?:s|es)?' : '';
    const pattern = new RegExp(`(?:^|[^a-z0-9])${escaped}${pluralSuffix}(?:$|[^a-z0-9])`, 'i');
    return pattern.test(text);
  }
  const pattern = new RegExp(`(?:^|[\\s,।?!.])${escaped}(?:$|[\\s,।?!.])`, 'i');
  return pattern.test(text);
}

function matchCrop(text: string): CropId | null {
  const candidates: Array<{ id: CropId; alias: string }> = [];
  for (const id of CROP_IDS) {
    const crop = CROPS[id];
    const terms = [id, crop.nameEn, crop.nameHi, ...crop.aliases];
    for (const alias of terms) {
      candidates.push({ id, alias });
    }
  }
  candidates.sort((a, b) => b.alias.length - a.alias.length);
  for (const candidate of candidates) {
    if (hasAliasMatch(text, candidate.alias, true)) {
      return candidate.id;
    }
  }
  return null;
}

function matchMandi(text: string): MandiId | null {
  const candidates: Array<{ id: MandiId; alias: string }> = [];
  for (const id of MANDI_IDS) {
    const mandi = MANDIS[id];
    const terms = [id, mandi.nameEn, mandi.nameHi, ...mandi.aliases];
    for (const alias of terms) {
      candidates.push({ id, alias });
    }
  }
  candidates.sort((a, b) => b.alias.length - a.alias.length);
  for (const candidate of candidates) {
    if (hasAliasMatch(text, candidate.alias, false)) {
      return candidate.id;
    }
  }
  return null;
}

function extractQuantityQuintals(rawText: string): number | null {
  const normalized = normalizeDigits(rawText);
  const patterns: Array<{ regex: RegExp; factor: number }> = [
    {
      regex:
        /(\d+(?:\.\d+)?)\s*(?:quintals?|qtls?|qtl|kuntals?|kvintals?|क्विंटल|कुंतल|क्विं)(?=$|[\s,।?!.])/i,
      factor: 1,
    },
    {
      regex: /(\d+(?:\.\d+)?)\s*(?:metric\s+tons?|tonnes?|tons?|टन)(?=$|[\s,।?!.])/i,
      factor: 10,
    },
    {
      regex: /(\d+(?:\.\d+)?)\s*(?:kilograms?|kgs?|kilos?|किलोग्राम|किलो|किग्रा)(?=$|[\s,।?!.])/i,
      factor: 0.01,
    },
  ];
  for (const { regex, factor } of patterns) {
    const match = regex.exec(normalized);
    if (match?.[1]) {
      const value = Math.round(Number(match[1]) * factor * 100) / 100;
      if (Number.isFinite(value) && value >= 1 && value <= 1000) {
        return value;
      }
    }
  }
  return null;
}

function matchStorage(rawText: string): StorageCapability | null {
  const lower = normalizeDigits(rawText).toLowerCase();
  if (/(no storage|cannot store|can't store|रख नहीं|भंडारण नहीं|सुविधा नहीं)/i.test(lower)) {
    return 'NONE';
  }
  if (/(1\s*month|one\s*month|30\s*days|1\s*महीन[ाे]|एक\s*महीन[ाे]|30\s*दिन)/i.test(lower)) {
    return 'UP_TO_1_MONTH';
  }
  if (
    /(2\s*weeks?|two\s*weeks?|14\s*days|15\s*days|fortnight|2\s*हफ्त[ाे]|दो\s*हफ्त[ाे]|दो\s*सप्ताह|15\s*दिन|14\s*दिन)/i.test(
      lower,
    )
  ) {
    return 'UP_TO_2_WEEKS';
  }
  if (
    /(1\s*week|one\s*week|a\s*week|7\s*days|5\s*days|ek\s*hafta|1\s*हफ्त[ाे]|एक\s*हफ्त[ाे]|एक\s*सप्ताह|7\s*दिन|5\s*दिन)/i.test(
      lower,
    )
  ) {
    return 'UP_TO_1_WEEK';
  }
  return null;
}

/**
 * Detects whether a transcript is primarily Hindi/Hinglish or English.
 */
export function detectTranscriptLanguage(transcript: string): 'hi' | 'en' {
  if (/[\u0900-\u097F]/.test(transcript) || HINGLISH_MARKERS.test(transcript)) {
    return 'hi';
  }
  return 'en';
}

function buildFocusedQuestion(
  crop: CropId | null,
  mandi: MandiId | null,
  quantity: number | null,
  language: 'hi' | 'en',
): string {
  if (!crop) {
    return language === 'hi' ? 'आप किस फसल के बारे में पूछ रहे हैं?' : 'Which crop are you asking about?';
  }
  if (!mandi) {
    return language === 'hi' ? 'आप किस मंडी में बेचना चाहते हैं?' : 'Which mandi will you sell in?';
  }
  if (quantity === null) {
    return language === 'hi'
      ? 'आपके पास उपज की मात्रा कितने क्विंटल है?'
      : 'How many quintals of produce do you have?';
  }
  return language === 'hi'
    ? 'कृपया फसल, मंडी और मात्रा (क्विंटल में) बताएं।'
    : 'Please share the crop, mandi name, and quantity in quintals.';
}

/**
 * Deterministically extracts crop, mandi, quantity, and storage from English or Hindi/Hinglish text.
 */
export function parseIntentDeterministically(
  transcript: string,
  preferredLanguage?: 'hi' | 'en',
): VoiceIntentOutput {
  const trimmed = transcript.trim().slice(0, 300);
  if (trimmed.length === 0) {
    const fallbackLang = preferredLanguage ?? 'hi';
    return {
      understood: false,
      crop: null,
      mandi: null,
      quantity_quintals: null,
      storage: null,
      language: fallbackLang,
      clarification_question: buildFocusedQuestion(null, null, null, fallbackLang),
    };
  }

  const language = detectTranscriptLanguage(trimmed);
  const crop = matchCrop(trimmed);
  const mandi = matchMandi(trimmed);
  const quantity = extractQuantityQuintals(trimmed);
  const storage = matchStorage(trimmed);
  const hasCore = crop !== null && mandi !== null && quantity !== null;
  const questionLang = preferredLanguage ?? language;

  return normalizeIntentConsistency({
    understood: hasCore,
    crop,
    mandi,
    quantity_quintals: quantity,
    storage,
    language,
    clarification_question: hasCore
      ? null
      : buildFocusedQuestion(crop, mandi, quantity, questionLang),
  });
}
