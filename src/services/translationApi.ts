import { SupportedLanguage, TranslationResult } from '../types/communication';
import { resolveBackendEndpoint } from './inferenceApi';

export const LANGUAGE_OPTIONS: Array<{
  code: SupportedLanguage;
  label: string;
  nativeLabel: string;
  speechLang: string;
}> = [
  { code: 'en', label: 'English', nativeLabel: 'English', speechLang: 'en-IN' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు', speechLang: 'te-IN' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', speechLang: 'hi-IN' },
];

export function getLanguageLabel(code?: SupportedLanguage): string {
  const found = LANGUAGE_OPTIONS.find((l) => l.code === code);
  return found ? `${found.label} (${found.nativeLabel})` : 'English';
}

export async function translateText(params: {
  text: string;
  sourceLang?: SupportedLanguage | 'auto';
  targetLang: SupportedLanguage;
  medicalContext?: boolean;
}): Promise<TranslationResult> {
  const { text, sourceLang = 'auto', targetLang, medicalContext = true } = params;
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      original_text: text,
      translated_text: '',
      source_lang: sourceLang,
      target_lang: targetLang,
      translated: false,
      error: 'Empty text provided.',
    };
  }

  if (sourceLang === targetLang) {
    return {
      original_text: trimmed,
      translated_text: trimmed,
      source_lang: sourceLang,
      target_lang: targetLang,
      translated: true,
      provider: 'identity',
    };
  }

  const url = resolveBackendEndpoint('/translate', '/api/translate');
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: trimmed,
        source_lang: sourceLang,
        target_lang: targetLang,
        medical_context: medicalContext,
      }),
    });

    if (res.status === 404) {
      return {
        original_text: trimmed,
        translated_text: trimmed,
        source_lang: sourceLang,
        target_lang: targetLang,
        translated: false,
        error: 'Translation endpoint is not yet deployed on the backend server. Redeploy backend/ to Render.',
      };
    }

    const data = await res.json();
    if (!res.ok) {
      return {
        original_text: trimmed,
        translated_text: trimmed,
        source_lang: sourceLang,
        target_lang: targetLang,
        translated: false,
        error: data.error || `Translation failed (HTTP ${res.status})`,
      };
    }
    return data;
  } catch (err) {
    return {
      original_text: trimmed,
      translated_text: trimmed,
      source_lang: sourceLang,
      target_lang: targetLang,
      translated: false,
      error: err instanceof Error ? err.message : 'Translation request failed.',
    };
  }
}
