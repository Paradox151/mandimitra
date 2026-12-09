import { deleteHistoryEntry, fetchHistory, fetchMeta } from './api.js';
import {
  bindHeaderAuthControls,
  createFirebaseAuthController,
  syncHeaderAuthUi,
  type FirebaseAuthController,
  type FirebaseModularSdk,
} from './firebase.js';
import { applyLanguage, getStrings, loadSavedLanguage, type LanguageCode } from './i18n/index.js';
import type { MetaResponse, SavedAdviceRecord } from './types.js';

interface HistoryState {
  lang: LanguageCode;
  meta: MetaResponse | null;
  items: SavedAdviceRecord[];
  loading: boolean;
  error: string | null;
  authController: FirebaseAuthController;
}

function setText(id: string, text: string): void {
  const node = document.getElementById(id);
  if (node) {
    node.textContent = text;
  }
}

function formatInr(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString('en-IN')}`;
}

function resolveNames(
  record: SavedAdviceRecord,
  lang: LanguageCode,
  meta: MetaResponse | null,
): { cropName: string; mandiName: string } {
  const crop = meta?.crops.find((c) => c.id === record.crop);
  const mandi = meta?.mandis.find((m) => m.id === record.mandi);
  return {
    cropName: crop ? (lang === 'hi' ? crop.nameHi : crop.nameEn) : record.crop,
    mandiName: mandi ? (lang === 'hi' ? mandi.nameHi : mandi.nameEn) : record.mandi,
  };
}

function buildHistoryItemCard(
  record: SavedAdviceRecord,
  state: HistoryState,
  onDelete: (id: string) => void,
): HTMLElement {
  const s = getStrings(state.lang);
  const { cropName, mandiName } = resolveNames(record, state.lang, state.meta);
  const card = document.createElement('article');
  card.className = 'card history-item-card';
  card.dataset['adviceId'] = record.id;

  const topRow = document.createElement('div');
  topRow.className = 'history-item-head';
  const verdictLabel =
    record.verdict === 'HOLD'
      ? s.verdictHold
      : record.verdict === 'SELL_NOW'
        ? s.verdictSellNow
        : s.verdictSellPartially;
  const verdictTone =
    record.verdict === 'HOLD'
      ? 'verdict-hold'
      : record.verdict === 'SELL_NOW'
        ? 'verdict-sell'
        : 'verdict-partial';

  const pill = document.createElement('span');
  pill.className = `history-verdict-pill ${verdictTone}`;
  pill.textContent =
    record.verdict === 'SELL_NOW'
      ? verdictLabel
      : `${verdictLabel} (${record.holdDays} ${s.daysLabel})`;

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'btn btn-outline history-delete-btn';
  delBtn.textContent = s.historyDeleteBtn;
  delBtn.addEventListener('click', () => {
    delBtn.disabled = true;
    delBtn.textContent = s.historyDeletingMsg;
    onDelete(record.id);
  });

  topRow.append(pill, delBtn);

  const heading = document.createElement('h2');
  heading.className = 'history-item-title';
  heading.textContent = `${cropName} • ${mandiName} (${record.quantityQuintals} ${s.historyQuantityUnit})`;

  const summary = document.createElement('p');
  summary.textContent = record.summaryOneLine;

  const metaLine = document.createElement('p');
  metaLine.className = 'muted-text';
  const dateText = record.createdAt.slice(0, 10);
  metaLine.textContent = `${s.historyExpectedGainLabel}: ${formatInr(record.expectedNetGainInr)} • ${s.historySavedOnLabel}: ${dateText} • ${s.historySampleTag}`;

  card.append(topRow, heading, summary, metaLine);
  return card;
}

function renderHistoryPage(state: HistoryState, fetchFn: typeof fetch): void {
  const s = getStrings(state.lang);
  applyLanguage(state.lang);
  setText('skip-link', s.skipToContent);
  setText('brand-title', s.appName);
  setText('nav-advisor', s.navAdvisor);
  setText('nav-history', s.navHistory);
  setText('nav-about', s.navAbout);
  const langBtn = document.getElementById('lang-toggle');
  if (langBtn) {
    langBtn.textContent = s.langToggleLabel;
    langBtn.setAttribute('aria-label', s.langToggleAria);
    langBtn.setAttribute('aria-pressed', String(state.lang === 'en'));
  }

  setText('history-title', s.historyTitle);
  setText('history-lead', s.historyLead);
  setText('history-back-btn', s.historyBackBtn);
  setText('footer-note', s.footerNote);
  syncHeaderAuthUi({ controller: state.authController, strings: s });

  const authPrompt = document.getElementById('history-auth-prompt');
  const googlePromptBtn = document.getElementById('history-google-btn');
  const guestPromptBtn = document.getElementById('history-guest-btn');
  const listEl = document.getElementById('history-list');
  const errorEl = document.getElementById('history-error');
  const emptyEl = document.getElementById('history-empty');

  const user = state.authController.getUser();
  if (authPrompt) {
    authPrompt.hidden = user !== null;
    setText(
      'history-signin-text',
      state.authController.isConfigured() ? s.historySignInPrompt : s.authNotConfiguredMsg,
    );
  }
  if (googlePromptBtn) {
    googlePromptBtn.textContent = s.signInGoogleBtn;
  }
  if (guestPromptBtn) {
    guestPromptBtn.textContent = s.signInGuestBtn;
  }
  if (errorEl) {
    errorEl.hidden = state.error === null;
    errorEl.textContent = state.error ?? '';
  }
  if (emptyEl) {
    emptyEl.hidden =
      user === null || state.loading || state.error !== null || state.items.length > 0;
    emptyEl.textContent = s.historyEmptyMsg;
  }
  if (listEl) {
    listEl.replaceChildren();
    if (user && !state.loading && state.items.length > 0) {
      for (const item of state.items) {
        listEl.appendChild(
          buildHistoryItemCard(item, state, (id) => {
            void handleDeleteRecord(state, id, fetchFn);
          }),
        );
      }
    }
  }
}

async function handleDeleteRecord(
  state: HistoryState,
  id: string,
  fetchFn: typeof fetch,
): Promise<void> {
  const token = await state.authController.getIdToken();
  if (!token) {
    return;
  }
  try {
    await deleteHistoryEntry(token, id, fetchFn);
    state.items = state.items.filter((item) => item.id !== id);
    state.error = null;
  } catch {
    state.error = getStrings(state.lang).historyDeleteErrorMsg;
  }
  renderHistoryPage(state, fetchFn);
}

async function loadHistoryForUser(state: HistoryState, fetchFn: typeof fetch): Promise<void> {
  const token = await state.authController.getIdToken();
  if (!token) {
    state.items = [];
    state.loading = false;
    renderHistoryPage(state, fetchFn);
    return;
  }
  state.loading = true;
  state.error = null;
  renderHistoryPage(state, fetchFn);
  try {
    const res = await fetchHistory(token, fetchFn);
    state.items = res.items;
  } catch {
    state.error = getStrings(state.lang).historyLoadErrorMsg;
  } finally {
    state.loading = false;
    renderHistoryPage(state, fetchFn);
  }
}

/**
 * Initializes the /history page with auth-gated history retrieval and deletion.
 */
export async function initHistoryPage(
  fetchFn: typeof fetch = fetch,
  options: { sdkLoader?: () => Promise<FirebaseModularSdk> } = {},
): Promise<void> {
  let ready = false;
  const authController = createFirebaseAuthController({
    fetchFn,
    ...(options.sdkLoader ? { sdkLoader: options.sdkLoader } : {}),
    onAuthChanged: () => {
      if (!ready) {
        return;
      }
      void loadHistoryForUser(state, fetchFn);
    },
    onAuthError: (kind) => {
      if (!ready) {
        return;
      }
      const s = getStrings(state.lang);
      state.error = kind === 'not-configured' ? s.authNotConfiguredMsg : s.authFailedMsg;
      renderHistoryPage(state, fetchFn);
    },
  });

  const state: HistoryState = {
    lang: loadSavedLanguage(),
    meta: null,
    items: [],
    loading: false,
    error: null,
    authController,
  };
  ready = true;

  renderHistoryPage(state, fetchFn);
  bindHeaderAuthControls({
    controller: authController,
    getStringsFn: () => getStrings(state.lang),
  });

  document.getElementById('lang-toggle')?.addEventListener('click', () => {
    state.lang = state.lang === 'hi' ? 'en' : 'hi';
    renderHistoryPage(state, fetchFn);
  });
  document.getElementById('history-google-btn')?.addEventListener('click', () => {
    void authController.signInGoogle();
  });
  document.getElementById('history-guest-btn')?.addEventListener('click', () => {
    void authController.signInGuest();
  });

  try {
    state.meta = await fetchMeta(fetchFn);
  } catch {
    state.meta = null;
  }
  await authController.loadConfig();
  await authController.init();
  await loadHistoryForUser(state, fetchFn);
}

if (typeof document !== 'undefined' && document.getElementById('history-title')) {
  void initHistoryPage();
}
