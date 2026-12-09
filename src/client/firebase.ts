import { fetchFirebaseConfig } from './api.js';
import type { UiStrings } from './i18n/types.js';
import type { AuthSessionUser, FirebaseConfigResponse } from './types.js';

const FIREBASE_APP_CDN = 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
const FIREBASE_AUTH_CDN = 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
const SESSION_HINT_KEY = 'mandimitra_auth_active';

/**
 * Minimal modular Firebase SDK contract loaded lazily only when sign-in is triggered.
 */
export interface FirebaseModularSdk {
  initializeApp(config: NonNullable<FirebaseConfigResponse['firebase']>): unknown;
  getAuth(app: unknown): unknown;
  onAuthStateChanged(auth: unknown, callback: (user: FirebaseSdkUser | null) => void): () => void;
  signInWithPopup(auth: unknown, provider: unknown): Promise<unknown>;
  signInAnonymously(auth: unknown): Promise<unknown>;
  signOut(auth: unknown): Promise<void>;
  createGoogleProvider(): unknown;
}

/**
 * Minimal user object exposed by Firebase Auth SDK.
 */
export interface FirebaseSdkUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  isAnonymous: boolean;
  getIdToken(forceRefresh?: boolean): Promise<string>;
}

/**
 * Stateful auth controller shared across MandiMitra pages.
 */
export interface FirebaseAuthController {
  init(): Promise<void>;
  loadConfig(): Promise<boolean>;
  isConfigured(): boolean;
  isConfigChecked(): boolean;
  getUser(): AuthSessionUser | null;
  getIdToken(): Promise<string | null>;
  signInGoogle(): Promise<void>;
  signInGuest(): Promise<void>;
  signOut(): Promise<void>;
}

async function defaultSdkLoader(): Promise<FirebaseModularSdk> {
  const appMod = (await import(FIREBASE_APP_CDN)) as {
    initializeApp: FirebaseModularSdk['initializeApp'];
  };
  const authMod = (await import(FIREBASE_AUTH_CDN)) as {
    getAuth: FirebaseModularSdk['getAuth'];
    onAuthStateChanged: FirebaseModularSdk['onAuthStateChanged'];
    signInWithPopup: FirebaseModularSdk['signInWithPopup'];
    signInAnonymously: FirebaseModularSdk['signInAnonymously'];
    signOut: FirebaseModularSdk['signOut'];
    GoogleAuthProvider: new () => unknown;
  };
  return {
    initializeApp: appMod.initializeApp,
    getAuth: authMod.getAuth,
    onAuthStateChanged: authMod.onAuthStateChanged,
    signInWithPopup: authMod.signInWithPopup,
    signInAnonymously: authMod.signInAnonymously,
    signOut: authMod.signOut,
    createGoogleProvider: () => new authMod.GoogleAuthProvider(),
  };
}

function toSessionUser(user: FirebaseSdkUser): AuthSessionUser {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    isAnonymous: Boolean(user.isAnonymous),
  };
}

function setSessionHint(active: boolean): void {
  try {
    if (typeof sessionStorage === 'undefined') {
      return;
    }
    if (active) {
      sessionStorage.setItem(SESSION_HINT_KEY, '1');
    } else {
      sessionStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function hasSessionHint(): boolean {
  try {
    return (
      typeof sessionStorage !== 'undefined' && sessionStorage.getItem(SESSION_HINT_KEY) === '1'
    );
  } catch {
    return false;
  }
}

function mapAuthErrorCode(err: unknown): 'popup-blocked' | 'failed' {
  if (err !== null && typeof err === 'object' && 'code' in err) {
    const code = String(err.code);
    if (code.includes('popup-blocked') || code.includes('popup-closed-by-user')) {
      return 'popup-blocked';
    }
  }
  return 'failed';
}

interface InternalAuthState {
  config: FirebaseConfigResponse | null;
  sdk: FirebaseModularSdk | null;
  authInstance: unknown;
  currentSdkUser: FirebaseSdkUser | null;
}

async function ensureConfigLoaded(
  state: InternalAuthState,
  fetchFn: typeof fetch,
): Promise<boolean> {
  if (!state.config) {
    try {
      state.config = await fetchFirebaseConfig(fetchFn);
    } catch {
      state.config = { firebaseConfigured: false, firebase: null };
    }
  }
  return Boolean(state.config.firebaseConfigured && state.config.firebase);
}

async function ensureSdkInitialized(params: {
  state: InternalAuthState;
  fetchFn: typeof fetch;
  loadSdk: () => Promise<FirebaseModularSdk>;
  onAuthChanged?: (user: AuthSessionUser | null) => void;
  onAuthError?: (kind: 'not-configured' | 'popup-blocked' | 'failed') => void;
}): Promise<boolean> {
  const { state, fetchFn, loadSdk, onAuthChanged, onAuthError } = params;
  const ok = await ensureConfigLoaded(state, fetchFn);
  if (!ok || !state.config?.firebase) {
    onAuthError?.('not-configured');
    return false;
  }
  if (!state.sdk) {
    state.sdk = await loadSdk();
    const app = state.sdk.initializeApp(state.config.firebase);
    state.authInstance = state.sdk.getAuth(app);
    state.sdk.onAuthStateChanged(state.authInstance, (user) => {
      state.currentSdkUser = user;
      setSessionHint(user !== null);
      onAuthChanged?.(user ? toSessionUser(user) : null);
    });
  }
  return true;
}

/**
 * Creates a lazy Firebase authentication controller that only loads the SDK on demand.
 */
export function createFirebaseAuthController(options: {
  fetchFn?: typeof fetch;
  sdkLoader?: () => Promise<FirebaseModularSdk>;
  onAuthChanged?: (user: AuthSessionUser | null) => void;
  onAuthError?: (kind: 'not-configured' | 'popup-blocked' | 'failed') => void;
}): FirebaseAuthController {
  const fetchFn = options.fetchFn ?? fetch;
  const loadSdk = options.sdkLoader ?? defaultSdkLoader;
  const state: InternalAuthState = {
    config: null,
    sdk: null,
    authInstance: null,
    currentSdkUser: null,
  };
  const ensureReady = (): Promise<boolean> =>
    ensureSdkInitialized({
      state,
      fetchFn,
      loadSdk,
      ...(options.onAuthChanged ? { onAuthChanged: options.onAuthChanged } : {}),
      ...(options.onAuthError ? { onAuthError: options.onAuthError } : {}),
    });

  return {
    async init(): Promise<void> {
      if (hasSessionHint() && (await ensureConfigLoaded(state, fetchFn))) {
        await ensureReady();
      }
    },
    loadConfig: () => ensureConfigLoaded(state, fetchFn),
    isConfigChecked: () => state.config !== null,
    isConfigured: () => Boolean(state.config?.firebaseConfigured && state.config.firebase),
    getUser: () => (state.currentSdkUser ? toSessionUser(state.currentSdkUser) : null),
    async getIdToken(): Promise<string | null> {
      try {
        return state.currentSdkUser ? await state.currentSdkUser.getIdToken() : null;
      } catch {
        return null;
      }
    },
    async signInGoogle(): Promise<void> {
      try {
        if ((await ensureReady()) && state.sdk && state.authInstance) {
          await state.sdk.signInWithPopup(state.authInstance, state.sdk.createGoogleProvider());
        }
      } catch (err) {
        options.onAuthError?.(mapAuthErrorCode(err));
      }
    },
    async signInGuest(): Promise<void> {
      try {
        if ((await ensureReady()) && state.sdk && state.authInstance) {
          await state.sdk.signInAnonymously(state.authInstance);
        }
      } catch {
        options.onAuthError?.('failed');
      }
    },
    async signOut(): Promise<void> {
      if (state.sdk && state.authInstance) {
        await state.sdk.signOut(state.authInstance);
        return;
      }
      state.currentSdkUser = null;
      setSessionHint(false);
      options.onAuthChanged?.(null);
    },
  };
}

function updateAuthButtonVisibility(user: AuthSessionUser | null, strings: UiStrings): void {
  const toggleBtn = document.getElementById('auth-toggle-btn');
  const googleBtn = document.getElementById('auth-google-btn');
  const guestBtn = document.getElementById('auth-guest-btn');
  const signOutBtn = document.getElementById('auth-signout-btn');
  if (toggleBtn) {
    toggleBtn.textContent = user ? (user.displayName ?? strings.authGuestLabel) : strings.signInBtn;
  }
  if (googleBtn) {
    googleBtn.textContent = strings.signInGoogleBtn;
    googleBtn.hidden = user !== null;
  }
  if (guestBtn) {
    guestBtn.textContent = strings.signInGuestBtn;
    guestBtn.hidden = user !== null;
  }
  if (signOutBtn) {
    signOutBtn.textContent = strings.signOutBtn;
    signOutBtn.hidden = user === null;
  }
}

/**
 * Synchronizes the shared header sign-in controls and panel with auth state and language.
 */
export function syncHeaderAuthUi(params: {
  controller: FirebaseAuthController;
  strings: UiStrings;
  statusMessage?: string | null;
}): void {
  const { controller, strings, statusMessage } = params;
  const user = controller.getUser();
  updateAuthButtonVisibility(user, strings);

  const userLabel = document.getElementById('auth-user-label');
  if (userLabel) {
    userLabel.textContent = user
      ? `${strings.authSignedInAs} ${user.displayName ?? user.email ?? strings.authGuestLabel}`
      : strings.authNoLoginRequiredNote;
  }
  const panel = document.getElementById('auth-panel');
  const noteEl = document.getElementById('auth-status-note');
  if (!noteEl) {
    return;
  }
  const showUnconfigured = Boolean(
    panel && !panel.hidden && controller.isConfigChecked() && !controller.isConfigured() && !user,
  );
  const effectiveMessage =
    statusMessage ?? (showUnconfigured ? strings.authNotConfiguredMsg : null);
  noteEl.hidden = effectiveMessage === null;
  noteEl.textContent = effectiveMessage ?? '';
}

/**
 * Wires header sign-in toggle and action buttons across pages.
 */
export function bindHeaderAuthControls(params: {
  controller: FirebaseAuthController;
  getStringsFn: () => UiStrings;
}): void {
  const { controller, getStringsFn } = params;
  const toggleBtn = document.getElementById('auth-toggle-btn');
  const panel = document.getElementById('auth-panel');

  toggleBtn?.addEventListener('click', () => {
    if (!panel) {
      return;
    }
    panel.hidden = !panel.hidden;
    toggleBtn.setAttribute('aria-expanded', String(!panel.hidden));
    syncHeaderAuthUi({ controller, strings: getStringsFn() });
    if (!panel.hidden && !controller.isConfigChecked()) {
      void controller.loadConfig().then(() => {
        syncHeaderAuthUi({ controller, strings: getStringsFn() });
      });
    }
  });
  document
    .getElementById('auth-google-btn')
    ?.addEventListener('click', () => void controller.signInGoogle());
  document
    .getElementById('auth-guest-btn')
    ?.addEventListener('click', () => void controller.signInGuest());
  document
    .getElementById('auth-signout-btn')
    ?.addEventListener('click', () => void controller.signOut());
}
