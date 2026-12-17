import React, { useEffect, useState } from 'react';
import { ArrowRight, Globe, Mic, Send, Trash2, Volume2 } from 'lucide-react';
import { speakText } from '../services/speech';
import { getLanguageLabel, LANGUAGE_OPTIONS, translateText } from '../services/translationApi';
import {
  AccessibilitySettings,
  AppPage,
  CommunicationMessage,
  InferenceHealth,
  SupportedLanguage,
} from '../types/communication';

interface DoctorDashboardProps {
  roomId: string;
  roomMessages: CommunicationMessage[];
  inferenceHealth: InferenceHealth;
  onNavigate: (page: AppPage) => void;
  onSendMessage: (msg: Omit<CommunicationMessage, 'id' | 'roomId' | 'timestamp'>) => void;
  onClearRoom: () => void;
  a11y: AccessibilitySettings;
  doctorLanguage: SupportedLanguage;
  onDoctorLanguageChange: (lang: SupportedLanguage) => void;
  patientLanguage: SupportedLanguage;
  onPatientLanguageChange: (lang: SupportedLanguage) => void;
}

export const DoctorDashboard: React.FC<DoctorDashboardProps> = ({
  roomId,
  roomMessages,
  inferenceHealth,
  onNavigate,
  onSendMessage,
  onClearRoom,
  a11y,
  doctorLanguage,
  onDoctorLanguageChange,
  patientLanguage,
  onPatientLanguageChange,
}) => {
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [translationNotice, setTranslationNotice] = useState<string | null>(null);
  const [autoTranslatedLatest, setAutoTranslatedLatest] = useState<{
    key: string;
    text: string;
    error?: string;
  } | null>(null);

  const patientMessages = roomMessages.filter((m) => m.senderRole === 'patient');
  const latestPatientMessage = patientMessages[patientMessages.length - 1];
  const latestOrigLang = latestPatientMessage?.originalLanguage || 'en';
  const latestCacheKey = latestPatientMessage ? `${latestPatientMessage.id}:${doctorLanguage}` : '';
  const hasPretranslatedMatch =
    Boolean(latestPatientMessage?.translatedText) &&
    latestPatientMessage?.translatedLanguage === doctorLanguage;

  useEffect(() => {
    if (!latestPatientMessage || hasPretranslatedMatch || doctorLanguage === latestOrigLang) {
      return;
    }
    if (autoTranslatedLatest?.key === latestCacheKey) {
      return;
    }
    let cancelled = false;
    translateText({
      text: latestPatientMessage.text,
      sourceLang: latestOrigLang,
      targetLang: doctorLanguage,
    }).then((res) => {
      if (cancelled) return;
      if (res.translated) {
        setAutoTranslatedLatest({ key: latestCacheKey, text: res.translated_text });
      } else {
        setAutoTranslatedLatest({ key: latestCacheKey, text: '', error: res.error });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    autoTranslatedLatest?.key,
    doctorLanguage,
    hasPretranslatedMatch,
    latestCacheKey,
    latestOrigLang,
    latestPatientMessage,
  ]);

  const resolvedPatientTranslation = hasPretranslatedMatch
    ? latestPatientMessage?.translatedText
    : autoTranslatedLatest?.key === latestCacheKey && autoTranslatedLatest.text
      ? autoTranslatedLatest.text
      : undefined;

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = replyText.trim();
    if (!cleaned || sending) return;
    setTranslationNotice(null);

    let translatedText: string | undefined;
    let translatedLanguage: SupportedLanguage | undefined;
    let translationProvider: string | undefined;
    let translationError: string | undefined;

    if (patientLanguage !== doctorLanguage) {
      setSending(true);
      const res = await translateText({
        text: cleaned,
        sourceLang: doctorLanguage,
        targetLang: patientLanguage,
      });
      setSending(false);
      if (res.translated) {
        translatedText = res.translated_text;
        translatedLanguage = patientLanguage;
        translationProvider = res.provider;
      } else {
        translationError = res.error;
        setTranslationNotice(res.error || 'Translation unavailable — sent original text.');
      }
    }

    onSendMessage({
      senderRole: 'doctor',
      senderName: 'Attending Physician',
      kind: 'text',
      text: cleaned,
      originalLanguage: doctorLanguage,
      translatedText,
      translatedLanguage,
      translationProvider,
      translationError,
    });
    setReplyText('');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Clinician Communication Console
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-1">
            Monitor incoming patient sign translations in real time and respond with speech-to-text captions.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('speech')}
            className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors whitespace-nowrap min-h-[44px] cursor-pointer"
          >
            <Mic className="w-4 h-4" />
            <span>Open Speech-to-Text</span>
          </button>
        </div>
      </div>

      {/* Language Selector Bar */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
          <Globe className="w-4 h-4 text-blue-700" />
          <span>Multilingual Consultation Languages</span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 font-medium">
            <span>Clinician Language</span>
            <select
              value={doctorLanguage}
              onChange={(e) => onDoctorLanguageChange(e.target.value as SupportedLanguage)}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold text-slate-900 focus:outline-2 focus:outline-blue-600"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label} ({opt.nativeLabel})
                </option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-2 text-slate-700 font-medium">
            <span>Translate Replies for Patient</span>
            <select
              value={patientLanguage}
              onChange={(e) => onPatientLanguageChange(e.target.value as SupportedLanguage)}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold text-slate-900 focus:outline-2 focus:outline-blue-600"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label} ({opt.nativeLabel})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Latest Patient Sign Spotlight */}
      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <p className="text-xs font-semibold text-blue-700">
            Latest Patient Translation · Room {roomId}
          </p>
          {latestPatientMessage && (
            <button
              type="button"
              onClick={() =>
                speakText(resolvedPatientTranslation || latestPatientMessage.text, {
                  rate: a11y.speechRate,
                  lang: resolvedPatientTranslation ? doctorLanguage : latestOrigLang,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-slate-200 hover:bg-blue-50 rounded-lg cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Speak Aloud ({resolvedPatientTranslation ? doctorLanguage.toUpperCase() : latestOrigLang.toUpperCase()})</span>
            </button>
          )}
        </div>

        {latestPatientMessage ? (
          <div>
            <p className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
              {resolvedPatientTranslation || latestPatientMessage.text}
            </p>
            {resolvedPatientTranslation && (
              <p className="text-sm text-slate-700 mt-2">
                Original ({getLanguageLabel(latestOrigLang)}): {latestPatientMessage.text}
              </p>
            )}
            {autoTranslatedLatest?.key === latestCacheKey && autoTranslatedLatest.error && (
              <p className="text-xs text-amber-800 mt-1.5">
                {autoTranslatedLatest.error} Showing original text.
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
              {latestPatientMessage.glosses && latestPatientMessage.glosses.length > 0 && (
                <span>Glosses: {latestPatientMessage.glosses.join(' · ')}</span>
              )}
              {latestPatientMessage.confidence !== undefined && (
                <span className="font-mono tabular-nums">
                  Confidence {(latestPatientMessage.confidence * 100).toFixed(1)}%
                </span>
              )}
              <span className="font-mono tabular-nums">
                {new Date(latestPatientMessage.timestamp).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-base text-slate-600">
            No patient signs received in room {roomId} yet. Patient messages from Live Recognition or Patient Hub appear here immediately.
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Quick Clinician Reply & Actions */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Respond to Patient
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Type a clear written response or launch full microphone dictation for continuous live captions.
              {patientLanguage !== doctorLanguage && (
                <> Replies in {getLanguageLabel(doctorLanguage)} will also be translated into {getLanguageLabel(patientLanguage)}.</>
              )}
            </p>
          </div>

          <form onSubmit={handleSendReply} className="space-y-3">
            <label htmlFor="doctor-quick-reply" className="sr-only">
              Reply to Patient
            </label>
            <textarea
              id="doctor-quick-reply"
              rows={3}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write instructions clearly for the patient (e.g., Please sit comfortably, I will check your temperature)..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-2 focus:outline-blue-600"
            />
            {translationNotice && (
              <p className="text-xs text-amber-800">{translationNotice}</p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={!replyText.trim() || sending}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl transition-colors min-h-[44px] cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{sending ? 'Translating & Sending...' : 'Send Caption to Patient'}</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('speech')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors min-h-[44px] cursor-pointer"
              >
                <Mic className="w-4 h-4 text-blue-700" />
                <span>Use Microphone Dictation</span>
              </button>
            </div>
          </form>

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <span>
              Inference Backend:{' '}
              <strong className="text-slate-900">
                {inferenceHealth.model_loaded ? 'PyTorch SignRecognizer Active' : 'Standby / Not Connected'}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('reference')}
              className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
            >
              <span>24-Sign Clinical Reference</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* Full Two-Way Consultation Stream */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-6 flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <h2 className="font-display text-base font-bold text-slate-900">
              Consultation Feed ({roomMessages.length})
            </h2>
            <button
              type="button"
              onClick={onClearRoom}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Room</span>
            </button>
          </div>

          <div className="mt-4 space-y-3 max-h-[340px] overflow-y-auto pr-1 flex-1">
            {roomMessages.length > 0 ? (
              roomMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-3.5 rounded-xl border ${
                    msg.senderRole === 'doctor'
                      ? 'bg-slate-50 border-slate-200'
                      : 'bg-blue-50/60 border-blue-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                    <span className="font-semibold text-slate-800">{msg.senderName}</span>
                    <span className="font-mono tabular-nums">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-slate-900">{msg.text}</p>
                  {msg.translatedText && (
                    <p className="text-sm font-semibold text-blue-800 mt-1">
                      [{getLanguageLabel(msg.translatedLanguage)}] {msg.translatedText}
                    </p>
                  )}
                </div>
              ))
            ) : (
              <div className="py-12 text-center text-sm text-slate-500">
                Consultation room {roomId} has no messages yet.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
