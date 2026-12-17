import { SupportedLanguage } from '../types/communication';

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeaking(): void {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function languageToSpeechCode(lang: SupportedLanguage | string): string {
  if (lang === 'te' || lang.startsWith('te')) return 'te-IN';
  if (lang === 'hi' || lang.startsWith('hi')) return 'hi-IN';
  if (lang === 'en') return 'en-IN';
  return lang || 'en-US';
}

export function hasVoiceForLanguage(lang: SupportedLanguage | string): boolean {
  if (!isSpeechSynthesisSupported()) return false;
  const targetPrefix = languageToSpeechCode(lang).split('-')[0].toLowerCase();
  const voices = window.speechSynthesis.getVoices();
  return voices.some((v) => v.lang.toLowerCase().startsWith(targetPrefix));
}

export function speakText(
  text: string,
  options?: {
    rate?: number;
    pitch?: number;
    lang?: string;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: () => void;
  }
): boolean {
  if (!isSpeechSynthesisSupported() || !text.trim()) {
    options?.onError?.();
    return false;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text.trim());
  utterance.rate = options?.rate ?? 0.98;
  utterance.pitch = options?.pitch ?? 1.0;
  const resolvedLang = options?.lang ? languageToSpeechCode(options.lang) : 'en-US';
  utterance.lang = resolvedLang;

  const langPrefix = resolvedLang.split('-')[0].toLowerCase();
  const voices = window.speechSynthesis.getVoices();
  const preferred =
    voices.find((v) => v.lang.toLowerCase() === resolvedLang.toLowerCase()) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix) && v.localService) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
  if (preferred) {
    utterance.voice = preferred;
  }

  if (options?.onStart) utterance.onstart = options.onStart;
  if (options?.onEnd) utterance.onend = options.onEnd;
  if (options?.onError) utterance.onerror = options.onError;

  window.speechSynthesis.speak(utterance);
  return true;
}
