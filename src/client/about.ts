import {
  bindHeaderAuthControls,
  createFirebaseAuthController,
  syncHeaderAuthUi,
  type FirebaseAuthController,
  type FirebaseModularSdk,
} from './firebase.js';
import { getStrings, loadSavedLanguage, type LanguageCode } from './i18n/index.js';
import { applySharedChromeStrings, setText } from './uiHelpers.js';

function renderList(id: string, items: readonly string[]): void {
  const list = document.getElementById(id);
  if (!list) {
    return;
  }
  list.replaceChildren();
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = item;
    list.appendChild(li);
  }
}

function renderAboutLanguage(lang: LanguageCode, authController?: FirebaseAuthController): void {
  const s = getStrings(lang);
  applySharedChromeStrings(lang, s);
  setText('about-title', s.aboutTitle);
  setText('about-lead', s.aboutLead);
  setText('about-challenge-title', s.aboutChallengeTitle);
  setText('about-challenge-body', s.aboutChallengeBody);
  setText('about-how-title', s.aboutHowItWorksTitle);
  renderList('about-how-list', s.aboutHowItWorksItems);
  setText('about-hybrid-title', s.aboutHybridTitle);
  setText('about-hybrid-body', s.aboutHybridBody);
  setText('about-metrics-title', s.aboutMetricsTitle);
  renderList('about-metrics-list', s.aboutMetricsItems);
  setText('about-assumptions-title', s.aboutAssumptionsTitle);
  renderList('about-assumptions-list', s.aboutAssumptionsItems);
  setText('about-limits-title', s.aboutLimitsTitle);
  setText('about-limits-body', s.aboutLimitsBody);
  setText('about-back-btn', s.aboutBackBtn);

  if (authController) {
    syncHeaderAuthUi({ controller: authController, strings: s });
  }
}

/**
 * Initializes the /about Methodology page with Hindi/English toggle and shared header auth controls.
 */
export function initAboutPage(
  fetchFn: typeof fetch = fetch,
  options: { sdkLoader?: () => Promise<FirebaseModularSdk> } = {},
): void {
  let lang: LanguageCode = loadSavedLanguage();
  const authController = createFirebaseAuthController({
    fetchFn,
    ...(options.sdkLoader ? { sdkLoader: options.sdkLoader } : {}),
    onAuthChanged: () =>
      syncHeaderAuthUi({ controller: authController, strings: getStrings(lang) }),
  });

  renderAboutLanguage(lang, authController);
  bindHeaderAuthControls({
    controller: authController,
    getStringsFn: () => getStrings(lang),
  });

  const toggleBtn = document.getElementById('lang-toggle');
  toggleBtn?.addEventListener('click', () => {
    lang = lang === 'hi' ? 'en' : 'hi';
    renderAboutLanguage(lang, authController);
  });

  void authController.init().then(() => {
    syncHeaderAuthUi({ controller: authController, strings: getStrings(lang) });
  });
}

if (typeof document !== 'undefined' && document.getElementById('about-title')) {
  initAboutPage();
}
