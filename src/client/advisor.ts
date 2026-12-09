import {
  ApiClientError,
  fetchMeta,
  fetchProfile,
  postAdvice,
  postIntent,
  updateProfile,
} from './api.js';
import {
  bindHeaderAuthControls,
  createFirebaseAuthController,
  syncHeaderAuthUi,
  type FirebaseAuthController,
  type FirebaseModularSdk,
} from './firebase.js';
import { applyLanguage, getStrings, loadSavedLanguage, type LanguageCode } from './i18n/index.js';
import { renderAdviceResult } from './resultView.js';
import type {
  AdviceRequestPayload,
  AdviceResponse,
  CropId,
  IntentResponse,
  MandiId,
  MetaResponse,
  StorageCapability,
} from './types.js';
import {
  isSpeechRecognitionSupported,
  speakText,
  startSpeechRecognition,
  stopSpeaking,
  waitForVoices,
  warmupVoices,
  type SpeechErrorReason,
  type SpeechPlaybackStatus,
  type VoiceRecognitionSession,
} from './voice.js';

interface AdvisorState {
  lang: LanguageCode;
  meta: MetaResponse | null;
  micState: 'idle' | 'listening' | 'processing';
  formExpanded: boolean;
  lastAdvice: AdviceResponse | null;
  pendingIntent: IntentResponse | null;
  recognitionSession: VoiceRecognitionSession | null;
  authController: FirebaseAuthController;
}

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing required element #${id}`);
  }
  return node as T;
}

function setText(id: string, text: string): void {
  const node = document.getElementById(id);
  if (node) {
    node.textContent = text;
  }
}

function populateSelectOptions(state: AdvisorState): void {
  if (!state.meta) {
    return;
  }
  const strings = getStrings(state.lang);
  const cropSelect = byId<HTMLSelectElement>('crop-select');
  const mandiSelect = byId<HTMLSelectElement>('mandi-select');
  const storageSelect = byId<HTMLSelectElement>('storage-select');

  const prevCrop = cropSelect.value;
  const prevMandi = mandiSelect.value;
  const prevStorage = storageSelect.value || 'UP_TO_1_WEEK';

  cropSelect.replaceChildren(new Option(strings.cropPlaceholder, ''));
  for (const crop of state.meta.crops) {
    cropSelect.appendChild(new Option(state.lang === 'hi' ? crop.nameHi : crop.nameEn, crop.id));
  }
  cropSelect.value = prevCrop;

  mandiSelect.replaceChildren(new Option(strings.mandiPlaceholder, ''));
  for (const mandi of state.meta.mandis) {
    mandiSelect.appendChild(
      new Option(state.lang === 'hi' ? mandi.nameHi : mandi.nameEn, mandi.id),
    );
  }
  mandiSelect.value = prevMandi;

  storageSelect.replaceChildren();
  for (const opt of state.meta.storageOptions) {
    storageSelect.appendChild(new Option(strings.storageOptions[opt.id], opt.id));
  }
  storageSelect.value = prevStorage;
}

function populateTextNodes(state: AdvisorState): void {
  const s = getStrings(state.lang);
  setText('skip-link', s.skipToContent);
  setText('brand-title', s.appName);
  setText('nav-advisor', s.navAdvisor);
  setText('nav-history', s.navHistory);
  setText('nav-about', s.navAbout);
  const langBtn = byId<HTMLButtonElement>('lang-toggle');
  langBtn.textContent = s.langToggleLabel;
  langBtn.setAttribute('aria-label', s.langToggleAria);
  langBtn.setAttribute('aria-pressed', String(state.lang === 'en'));
  setText('hero-title', s.heroTitle);
  setText('hero-subtitle', s.heroSubtitle);
  setText('mic-privacy-note', s.micPrivacyNote);
  setText('example-label', s.exampleLabel);
  setText('example-phrase-1', s.examplePhrase1);
  setText('example-phrase-2', s.examplePhrase2);
  setText('transcript-label', s.transcriptLabel);
  byId<HTMLTextAreaElement>('transcript-input').placeholder = s.transcriptPlaceholder;
  setText('submit-transcript-btn', s.submitTranscriptBtn);
  setText('form-title', s.formTitle);
  setText('crop-label', s.cropLabel);
  setText('mandi-label', s.mandiLabel);
  setText('quantity-label', s.quantityLabel);
  setText('quantity-hint', s.quantityHint);
  setText('storage-label', s.storageLabel);
  setText('submit-advice-btn', s.submitAdviceBtn);
  setText('save-default-mandi-btn', s.saveDefaultMandiBtn);
  setText('footer-note', s.footerNote);
}

function applyStaticLabels(state: AdvisorState): void {
  const s = getStrings(state.lang);
  applyLanguage(state.lang);
  populateTextNodes(state);
  const toggleBtn = byId<HTMLButtonElement>('toggle-form-btn');
  toggleBtn.textContent = state.formExpanded ? s.useFormToggleHide : s.useFormToggleShow;
  toggleBtn.setAttribute('aria-expanded', String(state.formExpanded));
  updateMicButtonUi(state);
  populateSelectOptions(state);
  syncHeaderAuthUi({ controller: state.authController, strings: s });
  updateSaveProfileButton(state);
  if (state.lastAdvice) {
    renderResultForState(state);
  }
}

function updateSaveProfileButton(state: AdvisorState): void {
  const btn = document.getElementById('save-default-mandi-btn');
  if (btn) {
    btn.hidden = state.authController.getUser() === null;
  }
}

function updateMicButtonUi(state: AdvisorState): void {
  const s = getStrings(state.lang);
  const micBtn = byId<HTMLButtonElement>('mic-button');
  const micLabel = byId<HTMLElement>('mic-button-label');
  const micStatus = byId<HTMLElement>('mic-status');
  micBtn.dataset['state'] = state.micState;
  if (state.micState === 'listening') {
    micLabel.textContent = s.micLabelListening;
    micStatus.textContent = s.micStatusListening;
  } else if (state.micState === 'processing') {
    micLabel.textContent = s.micLabelProcessing;
    micStatus.textContent = s.micStatusProcessing;
  } else {
    micLabel.textContent = s.micLabelIdle;
    micStatus.textContent = isSpeechRecognitionSupported()
      ? s.micStatusIdle
      : s.voiceUnsupportedMsg;
  }
}

function showFormSection(state: AdvisorState, expanded: boolean): void {
  state.formExpanded = expanded;
  const section = byId<HTMLElement>('manual-form-section');
  section.hidden = !expanded;
  const toggleBtn = byId<HTMLButtonElement>('toggle-form-btn');
  const s = getStrings(state.lang);
  toggleBtn.textContent = expanded ? s.useFormToggleHide : s.useFormToggleShow;
  toggleBtn.setAttribute('aria-expanded', String(expanded));
}

function showGlobalError(message: string | null): void {
  const box = byId<HTMLElement>('global-error');
  if (!message) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  box.hidden = false;
  box.textContent = message;
}

function setLoading(loading: boolean, message = ''): void {
  const box = byId<HTMLElement>('loading-status');
  const resultBox = byId<HTMLElement>('advice-result');
  resultBox.setAttribute('aria-busy', String(loading));
  if (!loading) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  box.hidden = false;
  box.textContent = message;
}

function updateVoicePlaybackStatus(state: AdvisorState, status: SpeechPlaybackStatus): void {
  const node = document.getElementById('voice-playback-status');
  if (!node) {
    return;
  }
  const s = getStrings(state.lang);
  if (status === 'speaking') {
    node.textContent = s.voicePlayingMsg;
  } else if (status === 'stopped') {
    node.textContent = s.voiceStoppedMsg;
  } else if (status === 'unsupported') {
    node.textContent = s.voicePlaybackUnsupportedMsg;
  } else if (status === 'no-hindi-voice') {
    node.textContent = s.voiceNoHindiVoiceMsg;
  } else if (status === 'autoplay-blocked') {
    node.textContent = s.voiceAutoplayBlockedMsg;
  } else {
    node.textContent = s.voicePlaybackFailedMsg;
  }
}

function playAdviceVoice(state: AdvisorState, script: string): void {
  speakText(script, state.lang, {
    onStatus: (status) => updateVoicePlaybackStatus(state, status),
  });
}

function renderResultForState(state: AdvisorState): void {
  const resultBox = byId<HTMLElement>('advice-result');
  if (!state.lastAdvice) {
    resultBox.replaceChildren();
    return;
  }
  const adviceData = state.lastAdvice;
  renderAdviceResult({
    container: resultBox,
    data: adviceData,
    strings: getStrings(state.lang),
    lang: state.lang,
    meta: state.meta,
    onReplay: () => playAdviceVoice(state, adviceData.advice.voice_script),
    onStop: () => {
      stopSpeaking();
      updateVoicePlaybackStatus(state, 'stopped');
    },
  });
}

function formatApiError(err: unknown, state: AdvisorState): string {
  const s = getStrings(state.lang);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return s.offlineErrorMsg;
  }
  if (err instanceof ApiClientError) {
    return `${s.adviceErrorPrefix} ${err.message}`;
  }
  return `${s.adviceErrorPrefix} ${err instanceof Error ? err.message : 'Network error'}`;
}

async function fetchAndRenderAdvice(
  state: AdvisorState,
  payload: AdviceRequestPayload,
  fetchFn: typeof fetch,
): Promise<void> {
  const s = getStrings(state.lang);
  showGlobalError(null);
  stopSpeaking();
  setLoading(true, s.loadingAdvice);
  try {
    const token = await state.authController.getIdToken();
    const response = await postAdvice(payload, fetchFn, token);
    await waitForVoices(350);
    state.lastAdvice = response;
    renderResultForState(state);
    playAdviceVoice(state, response.advice.voice_script);
  } catch (err) {
    showGlobalError(formatApiError(err, state));
  } finally {
    setLoading(false);
  }
}

function clearClarification(): void {
  const box = byId<HTMLElement>('clarification-box');
  box.hidden = true;
  box.replaceChildren();
}

function appendChoiceButton(container: HTMLElement, label: string, onClick: () => void): void {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-choice';
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  container.appendChild(btn);
}

function renderClarificationChoices(
  state: AdvisorState,
  intent: IntentResponse,
  fetchFn: typeof fetch,
): void {
  const s = getStrings(state.lang);
  const box = byId<HTMLElement>('clarification-box');
  box.replaceChildren();
  box.hidden = false;
  state.pendingIntent = intent;

  const title = document.createElement('p');
  title.className = 'clarification-question';
  title.textContent = intent.clarification_question ?? s.clarificationTitle;
  box.appendChild(title);

  const choices = document.createElement('div');
  choices.className = 'choice-grid';
  if (!intent.crop && state.meta) {
    for (const crop of state.meta.crops) {
      appendChoiceButton(choices, state.lang === 'hi' ? crop.nameHi : crop.nameEn, () => {
        byId<HTMLSelectElement>('crop-select').value = crop.id;
        void advanceIntentAfterChoice(state, { ...intent, crop: crop.id }, fetchFn);
      });
    }
  } else if (!intent.mandi && state.meta) {
    for (const mandi of state.meta.mandis) {
      appendChoiceButton(choices, state.lang === 'hi' ? mandi.nameHi : mandi.nameEn, () => {
        byId<HTMLSelectElement>('mandi-select').value = mandi.id;
        void advanceIntentAfterChoice(state, { ...intent, mandi: mandi.id }, fetchFn);
      });
    }
  } else if (!intent.quantity_quintals) {
    for (const qty of [5, 10, 20, 50]) {
      appendChoiceButton(choices, `${qty} qtl`, () => {
        byId<HTMLInputElement>('quantity-input').value = String(qty);
        void advanceIntentAfterChoice(state, { ...intent, quantity_quintals: qty }, fetchFn);
      });
    }
  }
  box.appendChild(choices);
}

async function advanceIntentAfterChoice(
  state: AdvisorState,
  intent: IntentResponse,
  fetchFn: typeof fetch,
): Promise<void> {
  if (intent.crop) {
    byId<HTMLSelectElement>('crop-select').value = intent.crop;
  }
  if (intent.mandi) {
    byId<HTMLSelectElement>('mandi-select').value = intent.mandi;
  }
  if (intent.quantity_quintals !== null) {
    byId<HTMLInputElement>('quantity-input').value = String(intent.quantity_quintals);
  }
  if (intent.storage) {
    byId<HTMLSelectElement>('storage-select').value = intent.storage;
  }
  if (intent.crop && intent.mandi && intent.quantity_quintals !== null) {
    clearClarification();
    await fetchAndRenderAdvice(
      state,
      {
        crop: intent.crop,
        mandi: intent.mandi,
        quantity_quintals: intent.quantity_quintals,
        storage: intent.storage ?? 'UP_TO_1_WEEK',
        language: state.lang,
      },
      fetchFn,
    );
    return;
  }
  renderClarificationChoices(state, intent, fetchFn);
}

async function handleTranscriptSubmit(state: AdvisorState, fetchFn: typeof fetch): Promise<void> {
  const s = getStrings(state.lang);
  const input = byId<HTMLTextAreaElement>('transcript-input');
  const transcript = input.value.trim();
  if (!transcript) {
    showGlobalError(s.validationTranscript);
    return;
  }
  showGlobalError(null);
  clearClarification();
  state.micState = 'processing';
  updateMicButtonUi(state);
  try {
    const intent = await postIntent(transcript, state.lang, fetchFn);
    if (intent.crop && intent.mandi && intent.quantity_quintals !== null && intent.understood) {
      await advanceIntentAfterChoice(state, intent, fetchFn);
    } else if (intent.crop || intent.mandi || intent.quantity_quintals !== null) {
      renderClarificationChoices(state, intent, fetchFn);
    } else {
      showGlobalError(intent.clarification_question ?? s.speechNoInputMsg);
      showFormSection(state, true);
    }
  } catch (err) {
    showGlobalError(formatApiError(err, state));
    showFormSection(state, true);
  } finally {
    state.micState = 'idle';
    updateMicButtonUi(state);
  }
}

function setFieldError(id: string, message: string | null): void {
  const node = byId<HTMLElement>(id);
  if (!message) {
    node.hidden = true;
    node.textContent = '';
    return;
  }
  node.hidden = false;
  node.textContent = message;
}

function validateForm(state: AdvisorState): AdviceRequestPayload | null {
  const s = getStrings(state.lang);
  const crop = byId<HTMLSelectElement>('crop-select').value as CropId | '';
  const mandi = byId<HTMLSelectElement>('mandi-select').value as MandiId | '';
  const qtyRaw = byId<HTMLInputElement>('quantity-input').value.trim();
  const storage = byId<HTMLSelectElement>('storage-select').value as StorageCapability | '';

  const qty = Number(qtyRaw);
  const cropErr = crop ? null : s.validationCrop;
  const mandiErr = mandi ? null : s.validationMandi;
  const qtyErr =
    qtyRaw.length > 0 && Number.isFinite(qty) && qty >= 1 && qty <= 1000
      ? null
      : s.validationQuantity;
  const storageErr = storage ? null : s.validationStorage;

  setFieldError('crop-error', cropErr);
  setFieldError('mandi-error', mandiErr);
  setFieldError('quantity-error', qtyErr);
  setFieldError('storage-error', storageErr);

  if (cropErr || mandiErr || qtyErr || storageErr || !crop || !mandi || !storage) {
    return null;
  }
  return {
    crop,
    mandi,
    quantity_quintals: qty,
    storage,
    language: state.lang,
  };
}

function handleSpeechError(state: AdvisorState, reason: SpeechErrorReason): void {
  const s = getStrings(state.lang);
  state.micState = 'idle';
  state.recognitionSession = null;
  updateMicButtonUi(state);
  const msg =
    reason === 'unsupported'
      ? s.voiceUnsupportedMsg
      : reason === 'permission-denied'
        ? s.micDeniedMsg
        : reason === 'no-speech'
          ? s.speechNoInputMsg
          : s.speechErrorMsg;
  showGlobalError(msg);
  showFormSection(state, true);
}

function toggleMic(state: AdvisorState, fetchFn: typeof fetch): void {
  if (state.micState === 'listening' && state.recognitionSession) {
    state.recognitionSession.stop();
    return;
  }
  if (state.micState === 'processing') {
    return;
  }
  showGlobalError(null);
  stopSpeaking();
  if (!isSpeechRecognitionSupported()) {
    handleSpeechError(state, 'unsupported');
    return;
  }
  state.micState = 'listening';
  updateMicButtonUi(state);
  const transcriptInput = byId<HTMLTextAreaElement>('transcript-input');
  state.recognitionSession = startSpeechRecognition(state.lang, {
    onTranscript: (text, isFinal) => {
      transcriptInput.value = text;
      if (isFinal && text.length > 0) {
        state.micState = 'idle';
        state.recognitionSession = null;
        updateMicButtonUi(state);
        void handleTranscriptSubmit(state, fetchFn);
      }
    },
    onError: (reason) => handleSpeechError(state, reason),
    onEnd: () => {
      if (state.micState === 'listening') {
        state.micState = 'idle';
        state.recognitionSession = null;
        updateMicButtonUi(state);
      }
    },
  });
}

async function loadMetadata(state: AdvisorState, fetchFn: typeof fetch): Promise<void> {
  const s = getStrings(state.lang);
  setLoading(true, s.loadingMeta);
  showGlobalError(null);
  try {
    state.meta = await fetchMeta(fetchFn);
    populateSelectOptions(state);
  } catch {
    showGlobalError(getStrings(state.lang).metaErrorMsg);
    showFormSection(state, true);
  } finally {
    setLoading(false);
  }
}

async function loadUserPreferences(state: AdvisorState, fetchFn: typeof fetch): Promise<void> {
  const token = await state.authController.getIdToken();
  if (!token) {
    return;
  }
  try {
    const { profile } = await fetchProfile(token, fetchFn);
    if (profile.language && profile.language !== state.lang) {
      state.lang = profile.language;
      applyStaticLabels(state);
    }
    const mandiSelect = document.getElementById('mandi-select') as HTMLSelectElement | null;
    if (mandiSelect && profile.homeMandi && !mandiSelect.value) {
      mandiSelect.value = profile.homeMandi;
    }
  } catch {
    // Profile prefill is optional and must never block advice flow
  }
}

async function handleSavePreferences(state: AdvisorState, fetchFn: typeof fetch): Promise<void> {
  const token = await state.authController.getIdToken();
  if (!token) {
    return;
  }
  const mandiVal = (document.getElementById('mandi-select') as HTMLSelectElement | null)?.value as
    MandiId | '';
  const statusEl = document.getElementById('profile-save-status');
  try {
    await updateProfile(
      token,
      {
        language: state.lang,
        ...(mandiVal ? { homeMandi: mandiVal } : {}),
      },
      fetchFn,
    );
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = getStrings(state.lang).defaultMandiSavedMsg;
    }
  } catch {
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = getStrings(state.lang).authFailedMsg;
    }
  }
}

/**
 * Boots the Advisor page controller on / with optional injected dependencies for tests.
 */
export async function initAdvisorPage(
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
      syncHeaderAuthUi({ controller: authController, strings: getStrings(state.lang) });
      updateSaveProfileButton(state);
      void loadUserPreferences(state, fetchFn);
    },
    onAuthError: (kind) => {
      if (!ready) {
        return;
      }
      const s = getStrings(state.lang);
      const msg =
        kind === 'not-configured'
          ? s.authNotConfiguredMsg
          : kind === 'popup-blocked'
            ? s.authPopupBlockedMsg
            : s.authFailedMsg;
      syncHeaderAuthUi({ controller: authController, strings: s, statusMessage: msg });
    },
  });

  const state: AdvisorState = {
    lang: loadSavedLanguage(),
    meta: null,
    micState: 'idle',
    formExpanded: !isSpeechRecognitionSupported(),
    lastAdvice: null,
    pendingIntent: null,
    recognitionSession: null,
    authController,
  };
  ready = true;

  applyStaticLabels(state);
  warmupVoices();
  bindHeaderAuthControls({
    controller: authController,
    getStringsFn: () => getStrings(state.lang),
  });
  showFormSection(state, state.formExpanded);
  if (!isSpeechRecognitionSupported()) {
    setText('mic-status', getStrings(state.lang).voiceUnsupportedMsg);
  }

  byId<HTMLButtonElement>('lang-toggle').addEventListener('click', () => {
    state.lang = state.lang === 'hi' ? 'en' : 'hi';
    applyStaticLabels(state);
  });
  byId<HTMLButtonElement>('mic-button').addEventListener('click', () => {
    toggleMic(state, fetchFn);
  });
  byId<HTMLButtonElement>('submit-transcript-btn').addEventListener('click', () => {
    void handleTranscriptSubmit(state, fetchFn);
  });
  byId<HTMLButtonElement>('toggle-form-btn').addEventListener('click', () => {
    showFormSection(state, !state.formExpanded);
  });
  byId<HTMLFormElement>('advice-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const payload = validateForm(state);
    if (payload) {
      void fetchAndRenderAdvice(state, payload, fetchFn);
    }
  });
  document.getElementById('save-default-mandi-btn')?.addEventListener('click', () => {
    void handleSavePreferences(state, fetchFn);
  });

  await Promise.all([loadMetadata(state, fetchFn), authController.init()]);
  syncHeaderAuthUi({ controller: authController, strings: getStrings(state.lang) });
  updateSaveProfileButton(state);
  await loadUserPreferences(state, fetchFn);
}

if (typeof document !== 'undefined' && document.getElementById('advice-form')) {
  void initAdvisorPage();
}
