import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Camera, Globe, MessageSquare, Trash2, Volume2 } from 'lucide-react';
import { ModelStatusNotice } from '../components/ModelStatusNotice';
import { MEDICAL_SIGNS, SYMPTOM_CONTEXT_CUES } from '../data/signs';
import { generateClinicalSentence } from '../services/inferenceApi';
import { speakText } from '../services/speech';
import { getLanguageLabel, LANGUAGE_OPTIONS, translateText } from '../services/translationApi';
import {
  AccessibilitySettings,
  AppPage,
  CommunicationMessage,
  InferenceHealth,
  SupportedLanguage,
} from '../types/communication';

interface PatientDashboardProps {
  roomId: string;
  roomMessages: CommunicationMessage[];
  inferenceHealth: InferenceHealth;
  checkingHealth: boolean;
  onRefreshHealth: () => void;
  onNavigate: (page: AppPage) => void;
  onSendMessage: (msg: Omit<CommunicationMessage, 'id' | 'roomId' | 'timestamp'>) => void;
  onClearRoom: () => void;
  a11y: AccessibilitySettings;
  patientLanguage: SupportedLanguage;
  onPatientLanguageChange: (lang: SupportedLanguage) => void;
  doctorLanguage: SupportedLanguage;
  onDoctorLanguageChange: (lang: SupportedLanguage) => void;
}

export const PatientDashboard: React.FC<PatientDashboardProps> = ({
  roomId,
  roomMessages,
  inferenceHealth,
  checkingHealth,
  onRefreshHealth,
  onNavigate,
  onSendMessage,
  onClearRoom,
  a11y,
  patientLanguage,
  onPatientLanguageChange,
  doctorLanguage,
  onDoctorLanguageChange,
}) => {
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [customNote, setCustomNote] = useState('');
  const [buildingSentence, setBuildingSentence] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [autoTranslatedLatest, setAutoTranslatedLatest] = useState<{
    key: string;
    text: string;
    error?: string;
  } | null>(null);

  const toggleSymptom = (id: string) => {
    setSelectedSymptoms((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSpeakAndSendSymptoms = async () => {
    if (selectedSymptoms.length === 0 && !customNote.trim()) return;
    setFeedbackError(null);
    let finalText = customNote.trim();

    if (!finalText && selectedSymptoms.length > 0) {
      setBuildingSentence(true);
      try {
        const res = await generateClinicalSentence(['Patient', 'sick'], selectedSymptoms);
        finalText = res.generated_sentence;
      } catch {
        finalText = `Patient reports: ${selectedSymptoms.join(', ')}.`;
      } finally {
        setBuildingSentence(false);
      }
    }

    const inferredSourceLang: SupportedLanguage = customNote.trim() ? patientLanguage : 'en';
    let translatedText: string | undefined;
    let translatedLanguage: SupportedLanguage | undefined;
    let translationProvider: string | undefined;
    let translationError: string | undefined;

    if (doctorLanguage !== inferredSourceLang) {
      setBuildingSentence(true);
      const tr = await translateText({
        text: finalText,
        sourceLang: inferredSourceLang,
        targetLang: doctorLanguage,
      });
      setBuildingSentence(false);
      if (tr.translated) {
        translatedText = tr.translated_text;
        translatedLanguage = doctorLanguage;
        translationProvider = tr.provider;
      } else {
        translationError = tr.error;
        setFeedbackError(tr.error || 'Translation unavailable — sent original message.');
      }
    }

    onSendMessage({
      senderRole: 'patient',
      senderName: 'Patient',
      kind: 'text',
      text: finalText,
      originalLanguage: inferredSourceLang,
      translatedText,
      translatedLanguage,
      translationProvider,
      translationError,
    });
    if (a11y.autoSpeakPatientSigns) {
      speakText(translatedText || finalText, {
        rate: a11y.speechRate,
        lang: translatedText ? translatedLanguage : inferredSourceLang,
      });
    }
    setSelectedSymptoms([]);
    setCustomNote('');
  };

  const latestDoctorMessage = [...roomMessages]
    .reverse()
    .find((m) => m.senderRole === 'doctor');

  const latestOrigLang = latestDoctorMessage?.originalLanguage || 'en';
  const latestCacheKey = latestDoctorMessage ? `${latestDoctorMessage.id}:${patientLanguage}` : '';
  const hasPretranslatedMatch =
    Boolean(latestDoctorMessage?.translatedText) &&
    latestDoctorMessage?.translatedLanguage === patientLanguage;

  useEffect(() => {
    if (!latestDoctorMessage || hasPretranslatedMatch || patientLanguage === latestOrigLang) {
      return;
    }
    if (autoTranslatedLatest?.key === latestCacheKey) {
      return;
    }
    let cancelled = false;
    translateText({
      text: latestDoctorMessage.text,
      sourceLang: latestOrigLang,
      targetLang: patientLanguage,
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
  }, [autoTranslatedLatest?.key, hasPretranslatedMatch, latestCacheKey, latestDoctorMessage, latestOrigLang, patientLanguage]);

  const resolvedDoctorTranslation =
    hasPretranslatedMatch
      ? latestDoctorMessage?.translatedText
      : autoTranslatedLatest?.key === latestCacheKey && autoTranslatedLatest.text
        ? autoTranslatedLatest.text
        : undefined;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Patient Communication Dashboard
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-1">
            Use live sign camera recognition, report symptoms clearly, and read clinician responses in large clinical text.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('recognize')}
          className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors whitespace-nowrap min-h-[44px] cursor-pointer"
        >
          <Camera className="w-4 h-4" />
          <span>Open Live Sign Camera</span>
        </button>
      </div>

      {/* Language Preferences Bar */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
          <Globe className="w-4 h-4 text-blue-700" />
          <span>Multilingual Consultation Languages</span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 font-medium">
            <span>My Language</span>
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
        </div>
      </div>

      <ModelStatusNotice
        health={inferenceHealth}
        checking={checkingHealth}
        onRefresh={onRefreshHealth}
        onOpenHelp={onNavigate}
      />

      {/* Large Incoming Clinician Caption Display */}
      <section className="rounded-2xl border border-blue-200 bg-blue-50/60 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <p className="text-xs font-semibold text-blue-800">
            Latest Clinician Message · Room {roomId}
          </p>
          {latestDoctorMessage && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  speakText(resolvedDoctorTranslation || latestDoctorMessage.text, {
                    rate: a11y.speechRate,
                    lang: resolvedDoctorTranslation ? patientLanguage : latestOrigLang,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-white border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Play Audio ({resolvedDoctorTranslation ? patientLanguage.toUpperCase() : latestOrigLang.toUpperCase()})</span>
              </button>
            </div>
          )}
        </div>

        {latestDoctorMessage ? (
          <div>
            <p className="font-display text-2xl sm:text-3xl font-bold text-slate-900 leading-snug">
              “{resolvedDoctorTranslation || latestDoctorMessage.text}”
            </p>
            {resolvedDoctorTranslation && (
              <p className="text-sm text-slate-700 mt-2">
                Original ({getLanguageLabel(latestOrigLang)}): “{latestDoctorMessage.text}”
              </p>
            )}
            {autoTranslatedLatest?.key === latestCacheKey && autoTranslatedLatest.error && (
              <p className="text-xs text-amber-800 mt-1.5">
                {autoTranslatedLatest.error} Showing original text.
              </p>
            )}
            <p className="text-xs text-slate-600 mt-3 font-mono tabular-nums">
              {latestDoctorMessage.senderName} ·{' '}
              {new Date(latestDoctorMessage.timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          </div>
        ) : (
          <p className="text-lg font-medium text-slate-700">
            Waiting for clinician speech or instructions in consultation room {roomId}.
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Symptom & Quick Clinical Builder */}
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Quick Symptom & Needs Reporting
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Select symptoms or type a brief note to speak aloud and send directly to the attending doctor.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {SYMPTOM_CONTEXT_CUES.map((cue) => {
              const active = selectedSymptoms.includes(cue.id);
              return (
                <button
                  key={cue.id}
                  type="button"
                  onClick={() => toggleSymptom(cue.id)}
                  className={`px-3.5 py-2.5 text-sm font-medium rounded-xl border text-left transition-colors min-h-[44px] cursor-pointer ${
                    active
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {cue.label}
                </button>
              );
            })}
          </div>

          <div>
            <label htmlFor="patient-note" className="block text-xs font-medium text-slate-600 mb-1.5">
              Optional Written Note for Clinician
            </label>
            <textarea
              id="patient-note"
              rows={2}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Type any additional details (e.g., pain started yesterday evening)..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-2 focus:outline-blue-600"
            />
          </div>

          {feedbackError && <p className="text-sm text-red-700">{feedbackError}</p>}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={buildingSentence || (selectedSymptoms.length === 0 && !customNote.trim())}
              onClick={handleSpeakAndSendSymptoms}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl transition-colors min-h-[44px] cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>{buildingSentence ? 'Sending...' : 'Speak & Send to Doctor'}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('reference')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors min-h-[44px] cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-blue-700" />
              <span>Browse {MEDICAL_SIGNS.length} Supported Signs</span>
            </button>
          </div>
        </section>

        {/* Live Room Transcript */}
        <section className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-blue-700" />
              <h2 className="font-display text-base font-bold text-slate-900">
                Active Conversation
              </h2>
            </div>
            <button
              type="button"
              onClick={onClearRoom}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>

          <div className="mt-4 space-y-3 max-h-[360px] overflow-y-auto pr-1 flex-1">
            {roomMessages.length > 0 ? (
              roomMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-3.5 rounded-xl border ${
                    msg.senderRole === 'patient'
                      ? 'bg-blue-50/60 border-blue-200'
                      : 'bg-slate-50 border-slate-200'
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
                  <p className="text-sm text-slate-900 font-medium">{msg.text}</p>
                  {msg.translatedText && (
                    <p className="text-sm text-blue-800 font-semibold mt-1">
                      [{getLanguageLabel(msg.translatedLanguage)}] {msg.translatedText}
                    </p>
                  )}
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-xs text-slate-500">
                      {msg.confidence !== undefined
                        ? `Confidence ${(msg.confidence * 100).toFixed(1)}%`
                        : msg.kind}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        speakText(msg.translatedText || msg.text, {
                          rate: a11y.speechRate,
                          lang: msg.translatedText
                            ? msg.translatedLanguage || 'en'
                            : msg.originalLanguage || 'en',
                        })
                      }
                      className="text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                    >
                      Listen
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="py-12 text-center text-sm text-slate-500">
                No messages in {roomId} yet. Start the live camera or send a symptom update.
              </div>
            )}
          </div>

          <div className="pt-4 mt-4 border-t border-slate-200 flex items-center justify-between">
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
            >
              <span>View Full History</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
