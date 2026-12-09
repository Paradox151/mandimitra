import type { LanguageCode } from './i18n/types.js';

/**
 * Error codes surfaced by the Web Speech recognition wrapper.
 */
export type SpeechErrorReason = 'unsupported' | 'permission-denied' | 'no-speech' | 'other';

/**
 * Lifecycle status emitted by speech synthesis playback.
 */
export type SpeechPlaybackStatus =
  'speaking' | 'stopped' | 'unsupported' | 'no-hindi-voice' | 'autoplay-blocked' | 'error';

/**
 * Callbacks for speech synthesis playback status updates.
 */
export interface SpeechPlaybackCallbacks {
  onStatus?: (status: SpeechPlaybackStatus, detail?: string) => void;
}

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  0: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  results: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

interface SpeechWindow extends Window {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
}

/**
 * Callbacks for active voice recognition session.
 */
export interface VoiceRecognitionCallbacks {
  onTranscript: (text: string, isFinal: boolean) => void;
  onError: (reason: SpeechErrorReason) => void;
  onEnd: () => void;
}

/**
 * Handle for stopping an active voice recognition session.
 */
export interface VoiceRecognitionSession {
  stop(): void;
}

let playbackToken = 0;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesListenerAttached = false;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  const win = window as SpeechWindow;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/**
 * Returns true if the browser supports Web Speech recognition.
 */
export function isSpeechRecognitionSupported(): boolean {
  return getSpeechCtor() !== null;
}

function bindRecognitionHandlers(
  recognition: BrowserSpeechRecognition,
  callbacks: VoiceRecognitionCallbacks,
): void {
  let reportedError = false;
  recognition.onresult = (event) => {
    let combined = '';
    let hasFinal = false;
    for (let i = 0; i < event.results.length; i += 1) {
      const result = event.results[i];
      combined += result?.[0]?.transcript ?? '';
      if (result?.isFinal) {
        hasFinal = true;
      }
    }
    callbacks.onTranscript(combined.trim(), hasFinal);
  };
  recognition.onerror = (event) => {
    reportedError = true;
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      callbacks.onError('permission-denied');
      return;
    }
    callbacks.onError(event.error === 'no-speech' ? 'no-speech' : 'other');
  };
  recognition.onend = () => {
    if (!reportedError) {
      callbacks.onEnd();
    }
  };
}

/**
 * Starts browser speech recognition in hi-IN or en-IN and streams transcripts.
 */
export function startSpeechRecognition(
  lang: LanguageCode,
  callbacks: VoiceRecognitionCallbacks,
): VoiceRecognitionSession | null {
  const Ctor = getSpeechCtor();
  if (!Ctor) {
    callbacks.onError('unsupported');
    return null;
  }
  const recognition = new Ctor();
  recognition.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;
  bindRecognitionHandlers(recognition, callbacks);

  try {
    recognition.start();
  } catch {
    callbacks.onError('other');
    return null;
  }

  return {
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors if recognition has already ended
      }
    },
  };
}

/**
 * Returns true if browser speechSynthesis is available.
 */
export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window.speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

function refreshVoicesFromSynth(synth: SpeechSynthesis): SpeechSynthesisVoice[] {
  if (typeof synth.getVoices !== 'function') {
    return cachedVoices;
  }
  const latest = synth.getVoices();
  if (latest.length > 0) {
    cachedVoices = latest;
  }
  return cachedVoices;
}

/**
 * Pre-warms browser TTS voices and subscribes to voiceschanged so voices are ready before playback.
 */
export function warmupVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) {
    cachedVoices = [];
    return [];
  }
  const synth = window.speechSynthesis;
  if (!voicesListenerAttached && typeof synth.addEventListener === 'function') {
    voicesListenerAttached = true;
    synth.addEventListener('voiceschanged', () => {
      refreshVoicesFromSynth(synth);
    });
  }
  return refreshVoicesFromSynth(synth);
}

/**
 * Waits briefly for asynchronous browser voices to load (used before async auto-playback).
 */
export async function waitForVoices(timeoutMs = 400): Promise<SpeechSynthesisVoice[]> {
  const initial = warmupVoices();
  if (initial.length > 0 || !isSpeechSynthesisSupported()) {
    return initial;
  }
  const synth = window.speechSynthesis;
  if (typeof synth.addEventListener !== 'function') {
    return initial;
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', done);
      }
      resolve(refreshVoicesFromSynth(synth));
    };
    const timer = setTimeout(done, timeoutMs);
    synth.addEventListener('voiceschanged', done);
  });
}

/**
 * Selects the best matching TTS voice for Hindi or English from available browser voices.
 */
export function selectVoiceForLanguage(
  voices: readonly SpeechSynthesisVoice[],
  lang: LanguageCode,
): { voice: SpeechSynthesisVoice | null; matchedLanguage: boolean } {
  if (voices.length === 0) {
    return { voice: null, matchedLanguage: false };
  }
  const targetLocale = lang === 'hi' ? 'hi-in' : 'en-in';
  const namePattern = lang === 'hi' ? /(hindi|हिन्दी)/i : /english/i;
  const matches = voices.filter(
    (v) =>
      v.lang.toLowerCase() === targetLocale ||
      v.lang.toLowerCase().startsWith(lang) ||
      namePattern.test(v.name),
  );
  if (matches.length === 0) {
    return { voice: null, matchedLanguage: false };
  }
  const exactLocal = matches.find((v) => v.lang.toLowerCase() === targetLocale && v.localService);
  if (exactLocal) {
    return { voice: exactLocal, matchedLanguage: true };
  }
  const exactAny = matches.find((v) => v.lang.toLowerCase() === targetLocale);
  if (exactAny) {
    return { voice: exactAny, matchedLanguage: true };
  }
  const localPrefix = matches.find((v) => v.localService);
  return { voice: localPrefix ?? matches[0] ?? null, matchedLanguage: true };
}

function mapErrorStatus(
  errorCode: string,
  lang: LanguageCode,
  missingHindiVoice: boolean,
): SpeechPlaybackStatus {
  if (errorCode === 'not-allowed') {
    return 'autoplay-blocked';
  }
  if (
    lang === 'hi' &&
    (missingHindiVoice || errorCode === 'language-unavailable' || errorCode === 'voice-unavailable')
  ) {
    return 'no-hindi-voice';
  }
  return 'error';
}

function attachUtteranceHandlers(params: {
  utterance: SpeechSynthesisUtterance;
  token: number;
  lang: LanguageCode;
  missingHindiVoice: boolean;
  callbacks?: SpeechPlaybackCallbacks;
}): void {
  const { utterance, token, lang, missingHindiVoice, callbacks } = params;
  let didStart = false;

  utterance.onstart = () => {
    if (token === playbackToken) {
      didStart = true;
      callbacks?.onStatus?.(missingHindiVoice ? 'no-hindi-voice' : 'speaking');
    }
  };
  utterance.onend = () => {
    if (token === playbackToken) {
      activeUtterance = null;
      if (didStart) {
        callbacks?.onStatus?.(missingHindiVoice ? 'no-hindi-voice' : 'stopped');
      } else {
        callbacks?.onStatus?.(missingHindiVoice ? 'no-hindi-voice' : 'error', 'no-audio-started');
      }
    }
  };
  utterance.onerror = (event) => {
    if (token !== playbackToken) {
      return;
    }
    activeUtterance = null;
    const errorCode =
      event && typeof event === 'object' && 'error' in event ? String(event.error) : 'unknown';
    callbacks?.onStatus?.(mapErrorStatus(errorCode, lang, missingHindiVoice), errorCode);
  };
}

function dispatchUtterance(
  synth: SpeechSynthesis,
  text: string,
  lang: LanguageCode,
  token: number,
  callbacks?: SpeechPlaybackCallbacks,
): void {
  if (token !== playbackToken) {
    return;
  }
  if (synth.paused && typeof synth.resume === 'function') {
    synth.resume();
  }
  const voices = refreshVoicesFromSynth(synth);
  const { voice, matchedLanguage } = selectVoiceForLanguage(voices, lang);
  const missingHindiVoice = lang === 'hi' && voices.length > 0 && !matchedLanguage;

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
  utterance.rate = 0.95;
  if (voice) {
    utterance.voice = voice;
  }
  activeUtterance = utterance;
  attachUtteranceHandlers({
    utterance,
    token,
    lang,
    missingHindiVoice,
    ...(callbacks ? { callbacks } : {}),
  });

  if (missingHindiVoice) {
    callbacks?.onStatus?.('no-hindi-voice', 'no-hi-voice-installed');
  }
  try {
    synth.speak(utterance);
  } catch {
    if (token === playbackToken) {
      activeUtterance = null;
      callbacks?.onStatus?.(missingHindiVoice ? 'no-hindi-voice' : 'error', 'speak-threw');
    }
  }
}

/**
 * Speaks a plain-language advice summary via Web Speech synthesis with synchronous user-gesture support.
 */
export function speakText(
  text: string,
  lang: LanguageCode,
  callbacks?: SpeechPlaybackCallbacks,
): boolean {
  const trimmed = text.trim();
  if (!isSpeechSynthesisSupported() || trimmed.length === 0) {
    callbacks?.onStatus?.('unsupported');
    return false;
  }

  const synth = window.speechSynthesis;
  warmupVoices();
  playbackToken += 1;
  const myToken = playbackToken;
  if (pendingTimer !== undefined) {
    clearTimeout(pendingTimer);
    pendingTimer = undefined;
  }

  const isBusy = Boolean(synth.speaking || synth.pending);
  if (isBusy) {
    synth.cancel();
    pendingTimer = setTimeout(() => {
      pendingTimer = undefined;
      dispatchUtterance(synth, trimmed, lang, myToken, callbacks);
    }, 50);
    return true;
  }

  dispatchUtterance(synth, trimmed, lang, myToken, callbacks);
  return true;
}

/**
 * Stops any active speech synthesis playback immediately.
 */
export function stopSpeaking(): void {
  playbackToken += 1;
  if (pendingTimer !== undefined) {
    clearTimeout(pendingTimer);
    pendingTimer = undefined;
  }
  activeUtterance = null;
  if (typeof window.speechSynthesis !== 'undefined') {
    window.speechSynthesis.cancel();
  }
}

/**
 * Resets internal voice cache and listener state (intended for unit tests).
 */
export function resetVoiceStateForTest(): void {
  playbackToken += 1;
  if (pendingTimer !== undefined) {
    clearTimeout(pendingTimer);
    pendingTimer = undefined;
  }
  activeUtterance = null;
  cachedVoices = [];
  voicesListenerAttached = false;
}

/**
 * Returns the currently retained utterance reference (intended for unit tests).
 */
export function getActiveUtteranceForTest(): SpeechSynthesisUtterance | null {
  return activeUtterance;
}
