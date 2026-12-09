import { applyLanguage, type LanguageCode } from './i18n/index.js';
import type { UiStrings } from './i18n/types.js';
import type { AdviceResponse, CropId, MandiId, MetaResponse } from './types.js';

/**
 * Styling and localized badge details for a Sell vs. Hold verdict.
 */
export interface VerdictPresentation {
  label: string;
  toneClass: string;
  accentHex: string;
  softBgHex: string;
}

/**
 * Returns an existing DOM element by ID or throws a descriptive error.
 */
export function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing required element #${id}`);
  }
  return node as T;
}

/**
 * Safely updates textContent on an element if present in the DOM.
 */
export function setText(id: string, text: string): void {
  const node = document.getElementById(id);
  if (node) {
    node.textContent = text;
  }
}

/**
 * Creates a typed HTML element with optional class name and text content.
 */
export function createDomEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/**
 * Formats an INR value using Indian comma grouping and the rupee symbol.
 */
export function formatInr(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString('en-IN')}`;
}

/**
 * Formats an INR value using ASCII `Rs` for font-independent Canvas rendering.
 */
export function formatRupeesAscii(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}Rs ${Math.abs(Math.round(amount)).toLocaleString('en-IN')}`;
}

/**
 * Resolves a localized crop label from loaded metadata, falling back to the ID.
 */
export function resolveCropLabel(
  cropId: CropId,
  lang: LanguageCode,
  meta: MetaResponse | null,
): string {
  const match = meta?.crops.find((c) => c.id === cropId);
  return match ? (lang === 'hi' ? match.nameHi : match.nameEn) : cropId;
}

/**
 * Resolves a localized mandi label from loaded metadata, falling back to the ID.
 */
export function resolveMandiLabel(
  mandiId: MandiId,
  lang: LanguageCode,
  meta: MetaResponse | null,
): string {
  const match = meta?.mandis.find((m) => m.id === mandiId);
  return match ? (lang === 'hi' ? match.nameHi : match.nameEn) : mandiId;
}

/**
 * Maps a verdict enum to localized label, CSS modifier class, and accessible palette colors.
 */
export function getVerdictPresentation(
  verdict: AdviceResponse['advice']['verdict'],
  strings: UiStrings,
): VerdictPresentation {
  if (verdict === 'HOLD') {
    return {
      label: strings.verdictHold,
      toneClass: 'verdict-hold',
      accentHex: '#1B5E20',
      softBgHex: '#E8F5E9',
    };
  }
  if (verdict === 'SELL_NOW') {
    return {
      label: strings.verdictSellNow,
      toneClass: 'verdict-sell',
      accentHex: '#B00020',
      softBgHex: '#FDECEE',
    };
  }
  return {
    label: strings.verdictSellPartially,
    toneClass: 'verdict-partial',
    accentHex: '#B26A00',
    softBgHex: '#FFF4E0',
  };
}

/**
 * Applies shared header navigation, skip link, language toggle, and footer strings across pages.
 */
export function applySharedChromeStrings(lang: LanguageCode, strings: UiStrings): void {
  applyLanguage(lang);
  setText('skip-link', strings.skipToContent);
  setText('brand-title', strings.appName);
  setText('nav-advisor', strings.navAdvisor);
  setText('nav-history', strings.navHistory);
  setText('nav-about', strings.navAbout);
  const langBtn = document.getElementById('lang-toggle');
  if (langBtn) {
    langBtn.textContent = strings.langToggleLabel;
    langBtn.setAttribute('aria-label', strings.langToggleAria);
    langBtn.setAttribute('aria-pressed', String(lang === 'en'));
  }
  setText('footer-note', strings.footerNote);
}
