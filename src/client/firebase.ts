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
    if (typeof sessionStorage !== 'undefined') {
      if (active) {
        sessionStorage.setItem(SESSION_HINT_KEY, '1');
      } else {
        sessionStorage.removeItem(SESSION_HINT_KEY);
      }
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
    const code = String((err as { code: unknown }).code);
    if (code.includes('popup-blocked') || code.includes('popup-closed-by-user')) {
      return 'popup-blocked';
    }
  }
  return 'failed';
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
  let config: FirebaseConfigResponse | null = null;
  let sdk: FirebaseModularSdk | null = null;
  let authInstance: unknown = null;
  let currentSdkUser: FirebaseSdkUser | null = null;

  async function loadPublicConfig(): Promise<boolean> {
    if (!config) {
      try {
        config = await fetchFirebaseConfig(fetchFn);
      } catch {
        config = { firebaseConfigured: false, firebase: null };
      }
    }
    return Boolean(config.firebaseConfigured && config.firebase);
  }

  async function ensureSdkReady(): Promise<boolean> {
    const ok = await loadPublicConfig();
    if (!ok || !config?.firebase) {
      options.onAuthError?.('not-configured');
      return false;
    }
    if (!sdk) {
      sdk = await loadSdk();
      const app = sdk.initializeApp(config.firebase);
      authInstance = sdk.getAuth(app);
      sdk.onAuthStateChanged(authInstance, (user) => {
        currentSdkUser = user;
        setSessionHint(user !== null);
        options.onAuthChanged?.(user ? toSessionUser(user) : null);
      });
    }
    return true;
  }

  return {
    async init(): Promise<void> {
      if (!hasSessionHint()) {
        return;
      }
      if (await loadPublicConfig()) {
        await ensureSdkReady();
      }
    },

    async loadConfig(): Promise<boolean> {
      return loadPublicConfig();
    },

    isConfigChecked(): boolean {
      return config !== null;
    },

    isConfigured(): boolean {
      return Boolean(config?.firebaseConfigured && config.firebase);
    },

    getUser(): AuthSessionUser | null {
      return currentSdkUser ? toSessionUser(currentSdkUser) : null;
    },

    async getIdToken(): Promise<string | null> {
      if (!currentSdkUser) {
        return null;
      }
      try {
        return await currentSdkUser.getIdToken();
      } catch {
        return null;
      }
    },

    async signInGoogle(): Promise<void> {
      try {
        const ready = await ensureSdkReady();
        if (!ready || !sdk || !authInstance) {
          return;
        }
        await sdk.signInWithPopup(authInstance, sdk.createGoogleProvider());
      } catch (err) {
        options.onAuthError?.(mapAuthErrorCode(err));
      }
    },

    async signInGuest(): Promise<void> {
      try {
        const ready = await ensureSdkReady();
        if (!ready || !sdk || !authInstance) {
          return;
        }
        await sdk.signInAnonymously(authInstance);
      } catch {
        options.onAuthError?.('failed');
      }
    },

    async signOut(): Promise<void> {
      if (!sdk || !authInstance) {
        currentSdkUser = null;
        setSessionHint(false);
        options.onAuthChanged?.(null);
        return;
      }
      await sdk.signOut(authInstance);
    },
  };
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
  const toggleBtn = document.getElementById('auth-toggle-btn');
  const panel = document.getElementById('auth-panel');
  const userLabel = document.getElementById('auth-user-label');
  const googleBtn = document.getElementById('auth-google-btn') as HTMLButtonElement | null;
  const guestBtn = document.getElementById('auth-guest-btn') as HTMLButtonElement | null;
  const signOutBtn = document.getElementById('auth-signout-btn') as HTMLButtonElement | null;
  const noteEl = document.getElementById('auth-status-note');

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
  if (userLabel) {
    userLabel.textContent = user
      ? `${strings.authSignedInAs} ${user.displayName ?? user.email ?? strings.authGuestLabel}`
      : strings.authNoLoginRequiredNote;
  }
  if (noteEl) {
    if (statusMessage) {
      noteEl.hidden = false;
      noteEl.textContent = statusMessage;
    } else if (
      panel &&
      !panel.hidden &&
      controller.isConfigChecked() &&
      !controller.isConfigured() &&
      !user
    ) {
      noteEl.hidden = false;
      noteEl.textContent = strings.authNotConfiguredMsg;
    } else {
      noteEl.hidden = true;
      noteEl.textContent = '';
    }
  }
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
  const googleBtn = document.getElementById('auth-google-btn');
  const guestBtn = document.getElementById('auth-guest-btn');
  const signOutBtn = document.getElementById('auth-signout-btn');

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
  googleBtn?.addEventListener('click', () => {
    void controller.signInGoogle();
  });
  guestBtn?.addEventListener('click', () => {
    void controller.signInGuest();
  });
  signOutBtn?.addEventListener('click', () => {
    void controller.signOut();
  });
}
