import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Globe, Mic, MicOff, Send, Square, Trash2, Volume2 } from 'lucide-react';
import { speakText, stopSpeaking } from '../services/speech';
import { getLanguageLabel, LANGUAGE_OPTIONS, translateText } from '../services/translationApi';
import {
  AccessibilitySettings,
  CommunicationMessage,
  SupportedLanguage,
} from '../types/communication';

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string; confidence: number };
    };
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

interface SpeechToTextPageProps {
  roomId: string;
  roomMessages: CommunicationMessage[];
  onSendMessage: (msg: Omit<CommunicationMessage, 'id' | 'roomId' | 'timestamp'>) => void;
  onClearHistory: () => void;
  a11y: AccessibilitySettings;
  doctorLanguage: SupportedLanguage;
  onDoctorLanguageChange: (lang: SupportedLanguage) => void;
  patientLanguage: SupportedLanguage;
  onPatientLanguageChange: (lang: SupportedLanguage) => void;
}

type SpeechRecognitionLang = 'en-US' | 'en-IN' | 'en-GB' | 'te-IN' | 'hi-IN';

function speechLangToSupported(lang: SpeechRecognitionLang): SupportedLanguage {
  if (lang.startsWith('te')) return 'te';
  if (lang.startsWith('hi')) return 'hi';
  return 'en';
}

function supportedToSpeechLang(lang: SupportedLanguage): SpeechRecognitionLang {
  if (lang === 'te') return 'te-IN';
  if (lang === 'hi') return 'hi-IN';
  return 'en-IN';
}

const CLINICAL_PHRASES = [
  'Hello, I am your attending doctor. How are you feeling today?',
  'Please take this medicine after meals twice daily.',
  'Are you experiencing fever, cold, or weakness?',
  'Your vitals look stable. Please rest and drink water.',
];

export const SpeechToTextPage: React.FC<SpeechToTextPageProps> = ({
  roomId,
  roomMessages,
  onSendMessage,
  onClearHistory,
  a11y,
  doctorLanguage,
  onDoctorLanguageChange,
  patientLanguage,
  onPatientLanguageChange,
}) => {
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const manualStopRef = useRef(false);

  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [language, setLanguage] = useState<SpeechRecognitionLang>(() =>
    supportedToSpeechLang(doctorLanguage)
  );
  const [autoSendFinal, setAutoSendFinal] = useState(true);
  const [interimText, setInterimText] = useState('');
  const [draftTranscript, setDraftTranscript] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [translatingSend, setTranslatingSend] = useState(false);
  const [translationNotice, setTranslationNotice] = useState<string | null>(null);

  const patientLanguageRef = useRef(patientLanguage);
  patientLanguageRef.current = patientLanguage;
  const languageRef = useRef(language);
  languageRef.current = language;

  const speechApiSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const stopListening = useCallback(() => {
    manualStopRef.current = true;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop race
      }
      recognitionRef.current = null;
    }
    setListening(false);
    setInterimText('');
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening]);

  const sendDoctorMessageWithTranslation = useCallback(
    async (rawText: string, kind: 'speech' | 'text', explicitSourceLang?: SupportedLanguage) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      const sourceLang = explicitSourceLang || speechLangToSupported(languageRef.current);
      const targetLang = patientLanguageRef.current;

      let translatedText: string | undefined;
      let translatedLanguage: SupportedLanguage | undefined;
      let translationProvider: string | undefined;
      let translationError: string | undefined;

      if (targetLang !== sourceLang) {
        setTranslatingSend(true);
        const res = await translateText({
          text: cleaned,
          sourceLang,
          targetLang,
        });
        setTranslatingSend(false);
        if (res.translated) {
          translatedText = res.translated_text;
          translatedLanguage = targetLang;
          translationProvider = res.provider;
          setTranslationNotice(null);
        } else {
          translationError = res.error;
          setTranslationNotice(res.error || 'Translation unavailable — original caption sent.');
        }
      }

      onSendMessage({
        senderRole: 'doctor',
        senderName: 'Attending Physician',
        kind,
        text: cleaned,
        originalLanguage: sourceLang,
        translatedText,
        translatedLanguage,
        translationProvider,
        translationError,
      });
    },
    [onSendMessage]
  );

  const startListening = useCallback(async () => {
    setMicError(null);
    if (!speechApiSupported) {
      setMicError(
        'Browser SpeechRecognition is not supported in this browser. Use Chrome/Edge or type directly in the caption box below.'
      );
      return;
    }

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch (err) {
        if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
          setMicError('Microphone permission was denied. Please enable microphone access in your browser settings.');
        } else {
          setMicError('Could not access microphone device.');
        }
        return;
      }
    }

    const RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!RecognitionCtor) return;

    const recognition = new RecognitionCtor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = language;
    manualStopRef.current = false;

    recognition.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const text = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalChunk += text + ' ';
        } else {
          interim += text;
        }
      }

      setInterimText(interim.trim());
      if (finalChunk.trim()) {
        const cleaned = finalChunk.trim();
        setDraftTranscript((prev) => (prev ? `${prev} ${cleaned}` : cleaned));
        if (autoSendFinal) {
          void sendDoctorMessageWithTranslation(cleaned, 'speech');
        }
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setMicError('Microphone access was blocked by the browser.');
        stopListening();
      } else if (event.error === 'no-speech') {
        // Keep listening quietly
      } else if (event.error !== 'aborted') {
        setMicError(`Speech recognition error: ${event.error}`);
      }
    };

    recognition.onend = () => {
      if (!manualStopRef.current) {
        try {
          recognition.start();
        } catch {
          setListening(false);
        }
      } else {
        setListening(false);
      }
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
      setListening(true);
    } catch (err) {
      setMicError(err instanceof Error ? err.message : 'Unable to start speech recognition.');
      setListening(false);
    }
  }, [autoSendFinal, language, sendDoctorMessageWithTranslation, speechApiSupported, stopListening]);

  const handleSendManualOrDraft = async () => {
    const text = draftTranscript.trim();
    if (!text) return;
    await sendDoctorMessageWithTranslation(text, 'speech');
    setDraftTranscript('');
  };

  const handleSpeak = (text: string, lang?: string) => {
    if (!text.trim()) return;
    speakText(text, {
      rate: a11y.speechRate,
      lang: lang || language,
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
    });
  };

  const doctorHistory = roomMessages.filter((m) => m.senderRole === 'doctor');
  const patientHistory = roomMessages.filter((m) => m.senderRole === 'patient');

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Doctor Speech-to-Text Communication
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-1">
            Speak naturally into your microphone to convert clinical instructions into clear, high-contrast captions for the patient.
          </p>
        </div>
        <button
          type="button"
          onClick={onClearHistory}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer self-start sm:self-auto"
        >
          <Trash2 className="w-4 h-4" />
          <span>Clear Conversation</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Microphone Controls & Transcript Editor */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {!listening ? (
                  <button
                    type="button"
                    onClick={startListening}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors min-h-[44px] cursor-pointer"
                  >
                    <Mic className="w-4 h-4" />
                    <span>Start Listening</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopListening}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors min-h-[44px] cursor-pointer"
                  >
                    <MicOff className="w-4 h-4" />
                    <span>Stop Listening</span>
                  </button>
                )}

                <span className="text-sm font-medium text-slate-600">
                  {listening ? 'Microphone active · Listening...' : 'Microphone idle'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label htmlFor="speech-lang" className="text-xs font-medium text-slate-600">
                    Speech Input
                  </label>
                  <select
                    id="speech-lang"
                    value={language}
                    disabled={listening}
                    onChange={(e) => {
                      const next = e.target.value as SpeechRecognitionLang;
                      setLanguage(next);
                      onDoctorLanguageChange(speechLangToSupported(next));
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-2 focus:outline-blue-600"
                  >
                    <option value="en-US">English (US)</option>
                    <option value="en-IN">English (India)</option>
                    <option value="en-GB">English (UK)</option>
                    <option value="te-IN">Telugu (తెలుగు - IN)</option>
                    <option value="hi-IN">Hindi (हिन्दी - IN)</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <Globe className="w-3.5 h-3.5 text-blue-700" />
                  <label htmlFor="speech-target-lang" className="text-xs font-medium text-slate-600">
                    Patient Target
                  </label>
                  <select
                    id="speech-target-lang"
                    value={patientLanguage}
                    onChange={(e) => onPatientLanguageChange(e.target.value as SupportedLanguage)}
                    className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-2 focus:outline-blue-600"
                  >
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label} ({opt.nativeLabel})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {micError && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900">
                {micError}
              </div>
            )}

            {translationNotice && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                {translationNotice}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-xs text-slate-600 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSendFinal}
                  onChange={(e) => setAutoSendFinal(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Automatically display finalized speech in Patient Room {roomId}</span>
              </label>
            </div>

            {/* Live Interim Caption Preview */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 min-h-[96px]">
              <p className="text-xs font-medium text-slate-500 mb-1.5">Live Speech Caption</p>
              <p className="text-lg font-medium text-slate-900 leading-relaxed">
                {interimText || (listening ? 'Speak clearly into your microphone...' : 'Press Start Listening to capture spoken words.')}
              </p>
            </div>

            {/* Editable Transcript / Manual Fallback */}
            <div>
              <label htmlFor="doctor-draft" className="block text-xs font-medium text-slate-600 mb-1.5">
                Doctor Message / Transcript Buffer
              </label>
              <textarea
                id="doctor-draft"
                rows={3}
                value={draftTranscript}
                onChange={(e) => setDraftTranscript(e.target.value)}
                placeholder="Recognized speech accumulates here, or type a message directly for the patient..."
                className="w-full px-3.5 py-2.5 text-base border border-slate-200 rounded-xl focus:outline-2 focus:outline-blue-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!draftTranscript.trim() || translatingSend}
                onClick={handleSendManualOrDraft}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl transition-colors min-h-[44px] cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{translatingSend ? 'Translating & Sending...' : 'Send to Patient Screen'}</span>
              </button>

              {!speaking ? (
                <button
                  type="button"
                  disabled={!draftTranscript.trim()}
                  onClick={() => handleSpeak(draftTranscript, language)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-xl transition-colors min-h-[44px] cursor-pointer"
                >
                  <Volume2 className="w-4 h-4 text-blue-700" />
                  <span>Play TTS</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    stopSpeaking();
                    setSpeaking(false);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-xl min-h-[44px] cursor-pointer"
                >
                  <Square className="w-4 h-4" />
                  <span>Stop TTS</span>
                </button>
              )}

              {draftTranscript && (
                <button
                  type="button"
                  onClick={() => setDraftTranscript('')}
                  className="text-sm text-slate-500 hover:text-slate-800 px-2 py-2 cursor-pointer"
                >
                  Clear draft
                </button>
              )}
            </div>
          </div>

          {/* Quick Clinical Phrases */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-base font-semibold text-slate-900 mb-3">
              Common Clinical Phrases
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {CLINICAL_PHRASES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => void sendDoctorMessageWithTranslation(phrase, 'text', 'en')}
                  className="text-left p-3 rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-sm text-slate-800 transition-colors cursor-pointer"
                >
                  {phrase}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Incoming Patient Signs + Sent Doctor Captions Log */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-5">
            <h2 className="font-display text-sm font-bold text-blue-900 pb-3 border-b border-blue-200/70">
              Incoming Patient Signs in {roomId} ({patientHistory.length})
            </h2>
            {patientHistory.length > 0 ? (
              <div className="mt-3 space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
                {[...patientHistory].reverse().map((msg) => (
                  <div key={msg.id} className="p-3.5 rounded-xl bg-white border border-blue-200">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                      <span className="font-semibold text-blue-800">{msg.senderName}</span>
                      <span className="font-mono tabular-nums">
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900">{msg.text}</p>
                    {msg.translatedText && (
                      <p className="text-sm font-semibold text-blue-800 mt-1">
                        [{getLanguageLabel(msg.translatedLanguage)}] {msg.translatedText}
                      </p>
                    )}
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-xs text-slate-500">
                        {msg.confidence !== undefined
                          ? `${(msg.confidence * 100).toFixed(1)}% confidence`
                          : msg.kind}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleSpeak(
                            msg.translatedText || msg.text,
                            msg.translatedText ? msg.translatedLanguage : msg.originalLanguage
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Speak</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="pt-4 text-xs text-slate-600">
                Patient sign translations and symptom updates in room {roomId} appear here live.
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-base font-bold text-slate-900 pb-4 border-b border-slate-200">
              Displayed Patient Captions ({doctorHistory.length})
            </h2>

            <div className="mt-4 space-y-3 max-h-[380px] overflow-y-auto pr-1">
              {doctorHistory.length > 0 ? (
                [...doctorHistory].reverse().map((msg) => (
                  <div key={msg.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                      <span>{msg.kind === 'speech' ? 'Spoken Transcript' : 'Clinical Message'}</span>
                      <span className="font-mono tabular-nums">
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-base font-medium text-slate-900">{msg.text}</p>
                    {msg.translatedText && (
                      <p className="text-sm font-semibold text-blue-800 mt-1">
                        [{getLanguageLabel(msg.translatedLanguage)}] {msg.translatedText}
                      </p>
                    )}
                    <div className="mt-2.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          handleSpeak(
                            msg.translatedText || msg.text,
                            msg.translatedText ? msg.translatedLanguage : msg.originalLanguage
                          )
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Speak</span>
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <p className="py-10 text-center text-sm text-slate-500">
                  No clinician messages sent to {roomId} yet.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
