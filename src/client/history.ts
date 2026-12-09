import { deleteHistoryEntry, fetchHistory, fetchMeta } from './api.js';
import {
  bindHeaderAuthControls,
  createFirebaseAuthController,
  syncHeaderAuthUi,
  type FirebaseAuthController,
  type FirebaseModularSdk,
} from './firebase.js';
import { getStrings, loadSavedLanguage, type LanguageCode } from './i18n/index.js';
import type { MetaResponse, SavedAdviceRecord } from './types.js';
import {
  applySharedChromeStrings,
  createDomEl,
  formatInr,
  getVerdictPresentation,
  resolveCropLabel,
  resolveMandiLabel,
  setText,
} from './uiHelpers.js';

interface HistoryState {
  lang: LanguageCode;
  meta: MetaResponse | null;
  items: SavedAdviceRecord[];
  loading: boolean;
  error: string | null;
  authController: FirebaseAuthController;
}

function buildDeleteButton(
  recordId: string,
  label: string,
  deletingLabel: string,
  onDelete: (id: string) => void,
): HTMLButtonElement {
  const delBtn = createDomEl('button', 'btn btn-outline history-delete-btn', label);
  delBtn.type = 'button';
  delBtn.addEventListener('click', () => {
    delBtn.disabled = true;
    delBtn.textContent = deletingLabel;
    onDelete(recordId);
  });
  return delBtn;
}

function buildHistoryItemCard(
  record: SavedAdviceRecord,
  state: HistoryState,
  onDelete: (id: string) => void,
): HTMLElement {
  const s = getStrings(state.lang);
  const cropName = resolveCropLabel(record.crop, state.lang, state.meta);
  const mandiName = resolveMandiLabel(record.mandi, state.lang, state.meta);
  const presentation = getVerdictPresentation(record.verdict, s);
  const card = createDomEl('article', 'card history-item-card');
  card.dataset['adviceId'] = record.id;

  const topRow = createDomEl('div', 'history-item-head');
  const pillText =
    record.verdict === 'SELL_NOW'
      ? presentation.label
      : `${presentation.label} (${record.holdDays} ${s.daysLabel})`;
  const pill = createDomEl('span', `history-verdict-pill ${presentation.toneClass}`, pillText);
  topRow.append(
    pill,
    buildDeleteButton(record.id, s.historyDeleteBtn, s.historyDeletingMsg, onDelete),
  );

  const heading = createDomEl(
    'h2',
    'history-item-title',
    `${cropName} • ${mandiName} (${record.quantityQuintals} ${s.historyQuantityUnit})`,
  );
  const summary = createDomEl('p', undefined, record.summaryOneLine);
  const metaLine = createDomEl(
    'p',
    'muted-text',
    `${s.historyExpectedGainLabel}: ${formatInr(record.expectedNetGainInr)} • ${s.historySavedOnLabel}: ${record.createdAt.slice(0, 10)} • ${s.historySampleTag}`,
  );
  card.append(topRow, heading, summary, metaLine);
  return card;
}

function renderHistoryControlsAndAlerts(state: HistoryState, isSignedIn: boolean): void {
  const s = getStrings(state.lang);
  const authPrompt = document.getElementById('history-auth-prompt');
  if (authPrompt) {
    authPrompt.hidden = isSignedIn;
    setText(
      'history-signin-text',
      state.authController.isConfigured() ? s.historySignInPrompt : s.authNotConfiguredMsg,
    );
  }
  setText('history-google-btn', s.signInGoogleBtn);
  setText('history-guest-btn', s.signInGuestBtn);

  const errorEl = document.getElementById('history-error');
  if (errorEl) {
    errorEl.hidden = state.error === null;
    errorEl.textContent = state.error ?? '';
  }
  const emptyEl = document.getElementById('history-empty');
  if (emptyEl) {
    emptyEl.hidden = !isSignedIn || state.loading || state.error !== null || state.items.length > 0;
    emptyEl.textContent = s.historyEmptyMsg;
  }
}

function renderHistoryPage(state: HistoryState, fetchFn: typeof fetch): void {
  const s = getStrings(state.lang);
  applySharedChromeStrings(state.lang, s);
  setText('history-title', s.historyTitle);
  setText('history-lead', s.historyLead);
  setText('history-back-btn', s.historyBackBtn);
  syncHeaderAuthUi({ controller: state.authController, strings: s });

  const user = state.authController.getUser();
  renderHistoryControlsAndAlerts(state, user !== null);

  const listEl = document.getElementById('history-list');
  if (!listEl) {
    return;
  }
  listEl.replaceChildren();
  if (user && !state.loading && state.items.length > 0) {
    for (const item of state.items) {
      listEl.appendChild(
        buildHistoryItemCard(item, state, (id) => void handleDeleteRecord(state, id, fetchFn)),
      );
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

function bindHistoryPageEvents(state: HistoryState, fetchFn: typeof fetch): void {
  bindHeaderAuthControls({
    controller: state.authController,
    getStringsFn: () => getStrings(state.lang),
  });
  document.getElementById('lang-toggle')?.addEventListener('click', () => {
    state.lang = state.lang === 'hi' ? 'en' : 'hi';
    renderHistoryPage(state, fetchFn);
  });
  document.getElementById('history-google-btn')?.addEventListener('click', () => {
    void state.authController.signInGoogle();
  });
  document.getElementById('history-guest-btn')?.addEventListener('click', () => {
    void state.authController.signInGuest();
  });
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
      if (ready) {
        void loadHistoryForUser(state, fetchFn);
      }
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
  bindHistoryPageEvents(state, fetchFn);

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
