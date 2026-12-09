import type { LanguageCode } from './i18n/types.js';

/**
 * Error codes surfaced by the Web Speech recognition wrapper.
 */
export type SpeechErrorReason = 'unsupported' | 'permission-denied' | 'no-speech' | 'other';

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

  let latestTranscript = '';
  let reportedError = false;

  recognition.onresult = (event) => {
    let combined = '';
    let hasFinal = false;
    for (let i = 0; i < event.results.length; i += 1) {
      const result = event.results[i];
      const text = result?.[0]?.transcript ?? '';
      combined += text;
      if (result?.isFinal) {
        hasFinal = true;
      }
    }
    latestTranscript = combined.trim();
    callbacks.onTranscript(latestTranscript, hasFinal);
  };

  recognition.onerror = (event) => {
    reportedError = true;
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      callbacks.onError('permission-denied');
      return;
    }
    if (event.error === 'no-speech') {
      callbacks.onError('no-speech');
      return;
    }
    callbacks.onError('other');
  };

  recognition.onend = () => {
    if (!reportedError) {
      callbacks.onEnd();
    }
  };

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

/**
 * Speaks a plain-language advice summary via Web Speech synthesis without speaking errors.
 */
export function speakText(
  text: string,
  lang: LanguageCode,
  onStatusChange?: (speaking: boolean) => void,
): boolean {
  if (!isSpeechSynthesisSupported() || text.trim().length === 0) {
    onStatusChange?.(false);
    return false;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
  utterance.rate = 0.95;
  utterance.onstart = () => onStatusChange?.(true);
  utterance.onend = () => onStatusChange?.(false);
  utterance.onerror = () => onStatusChange?.(false);
  onStatusChange?.(true);
  window.speechSynthesis.speak(utterance);
  return true;
}

/**
 * Stops any active speech synthesis playback immediately.
 */
export function stopSpeaking(): void {
  if (typeof window.speechSynthesis !== 'undefined') {
    window.speechSynthesis.cancel();
  }
}
