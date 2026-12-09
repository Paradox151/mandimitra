import { EN_STRINGS } from './en.js';
import { HI_STRINGS } from './hi.js';
import type { LanguageCode, UiStrings } from './types.js';

export type { LanguageCode, UiStrings } from './types.js';

const STORAGE_KEY = 'mandimitra_lang';

/**
 * Returns the localized UI string dictionary for the selected language.
 */
export function getStrings(lang: LanguageCode): UiStrings {
  return lang === 'en' ? EN_STRINGS : HI_STRINGS;
}

/**
 * Reads the persisted UI language from localStorage, defaulting to Hindi ('hi').
 */
export function loadSavedLanguage(): LanguageCode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === 'en' ? 'en' : 'hi';
  } catch {
    return 'hi';
  }
}

/**
 * Persists the active UI language and updates <html lang>.
 */
export function applyLanguage(lang: LanguageCode): void {
  document.documentElement.lang = lang;
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Ignore storage unavailability in private browsing or test environments
  }
}
