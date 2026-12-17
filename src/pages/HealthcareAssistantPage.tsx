import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  FileText,
  Globe,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  askHealthcareAssistant,
  deleteHospitalDocument,
  fetchAdminAuthStatus,
  fetchRagDocuments,
  fetchRagStatus,
  loginAdmin,
  reindexHospitalDocuments,
  setupFirstRunAdmin,
  uploadHospitalDocument,
} from '../services/ragApi';
import { hasVoiceForLanguage, speakText, stopSpeaking } from '../services/speech';
import { getLanguageLabel, LANGUAGE_OPTIONS } from '../services/translationApi';
import {
  AccessibilitySettings,
  RagAdminAuthStatus,
  RagAskResult,
  RagDocument,
  RagStatus,
  SupportedLanguage,
} from '../types/communication';

interface HealthcareAssistantPageProps {
  language: SupportedLanguage;
  onLanguageChange: (lang: SupportedLanguage) => void;
  a11y: AccessibilitySettings;
}

interface AssistantChatEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  language: SupportedLanguage;
  originalEnglish?: string;
  grounded?: boolean;
  sources?: RagAskResult['sources'];
  disclaimer?: string;
  translationWarning?: string | null;
  llmLabel?: string;
  timestamp: string;
}

const DOCUMENT_CATEGORIES = [
  'General Hospital Info',
  'Departments & Timings',
  'Consultation Procedures',
  'Patient Instructions',
  'Emergency Contacts',
];

const SAMPLE_QUESTIONS = [
  'What are the outpatient visiting hours and registration steps?',
  'Which departments handle hearing, ENT, or speech consultations?',
  'How should a patient prepare before blood tests or fasting labs?',
  'Where is the emergency department located and what is the triage desk process?',
];

export const HealthcareAssistantPage: React.FC<HealthcareAssistantPageProps> = ({
  language,
  onLanguageChange,
  a11y,
}) => {
  const [messages, setMessages] = useState<AssistantChatEntry[]>([]);
  const [questionInput, setQuestionInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [showEnglishMap, setShowEnglishMap] = useState<Record<string, boolean>>({});

  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [ragStatus, setRagStatus] = useState<RagStatus | null>(null);
  const [adminAuth, setAdminAuth] = useState<RagAdminAuthStatus | null>(null);
  const [documents, setDocuments] = useState<RagDocument[]>([]);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  // Admin auth token held strictly in React component memory — never written to localStorage.
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [uploadCategory, setUploadCategory] = useState(DOCUMENT_CATEGORIES[0]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [adminNotice, setAdminNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const loadKnowledgeBaseInfo = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const [statusRes, docsRes, authRes] = await Promise.all([
        fetchRagStatus(),
        fetchRagDocuments(),
        fetchAdminAuthStatus(),
      ]);
      setRagStatus(statusRes);
      setDocuments(docsRes);
      setAdminAuth(authRes);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to reach Healthcare Assistant backend.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    loadKnowledgeBaseInfo();
    return () => {
      stopSpeaking();
    };
  }, [loadKnowledgeBaseInfo]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, asking]);

  const handleAsk = async (rawQuestion?: string) => {
    const q = (rawQuestion ?? questionInput).trim();
    if (!q || asking) return;
    setAskError(null);

    const userEntry: AssistantChatEntry = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: q,
      language,
      timestamp: new Date().toISOString(),
    };

    const recentHistory = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.originalEnglish || m.content,
    }));

    setMessages((prev) => [...prev, userEntry]);
    if (!rawQuestion) setQuestionInput('');
    setAsking(true);

    try {
      const res = await askHealthcareAssistant({
        question: q,
        language,
        history: recentHistory,
      });

      const assistantEntry: AssistantChatEntry = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: res.answer,
        language: res.language,
        originalEnglish:
          res.original_answer && res.original_answer !== res.answer ? res.original_answer : undefined,
        grounded: res.grounded,
        sources: res.sources,
        disclaimer: res.disclaimer,
        translationWarning: res.translation_warning,
        llmLabel: res.llm ? `${res.llm.provider} (${res.llm.model})` : undefined,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantEntry]);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Failed to query Healthcare Assistant.');
    } finally {
      setAsking(false);
    }
  };

  const handleSpeak = (entry: AssistantChatEntry) => {
    if (speakingId === entry.id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    speakText(entry.content, {
      lang: entry.language,
      rate: a11y.speechRate,
      onStart: () => setSpeakingId(entry.id),
      onEnd: () => setSpeakingId(null),
      onError: () => setSpeakingId(null),
    });
  };

  const handleAdminSetupOrLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAdminNotice(null);

    if (passcodeInput.trim().length < 6) {
      setAuthError('Enter your administrator passcode.');
      return;
    }

    if (adminAuth?.needs_first_run_setup) {
      if (passcodeInput.trim().length < 8) {
        setAuthError('First-run admin passcode must be at least 8 characters.');
        return;
      }
      if (passcodeInput !== confirmPasscodeInput) {
        setAuthError('Passcodes do not match.');
        return;
      }
    }

    setAuthSubmitting(true);
    try {
      const token = adminAuth?.needs_first_run_setup
        ? await setupFirstRunAdmin(passcodeInput)
        : await loginAdmin(passcodeInput);
      setAdminToken(token);
      setPasscodeInput('');
      setConfirmPasscodeInput('');
      await loadKnowledgeBaseInfo();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Administrator authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !selectedFile) return;
    setUploading(true);
    setAdminNotice(null);
    try {
      const res = await uploadHospitalDocument(selectedFile, uploadCategory, adminToken);
      setAdminNotice({ type: 'success', text: res.message });
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadKnowledgeBaseInfo();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      if (msg.toLowerCase().includes('unauthorized') || msg.toLowerCase().includes('expired')) {
        setAdminToken(null);
      }
      setAdminNotice({ type: 'error', text: msg });
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDocument = async (doc: RagDocument) => {
    if (!adminToken) return;
    setDeletingId(doc.doc_id);
    setAdminNotice(null);
    try {
      await deleteHospitalDocument(doc.doc_id, adminToken);
      setAdminNotice({ type: 'success', text: `Removed "${doc.filename}" from the index.` });
      await loadKnowledgeBaseInfo();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed.';
      if (msg.toLowerCase().includes('unauthorized') || msg.toLowerCase().includes('expired')) {
        setAdminToken(null);
      }
      setAdminNotice({ type: 'error', text: msg });
    } finally {
      setDeletingId(null);
    }
  };

  const handleReindex = async () => {
    if (!adminToken) return;
    setReindexing(true);
    setAdminNotice(null);
    try {
      const res = await reindexHospitalDocuments(adminToken);
      setAdminNotice({
        type: 'success',
        text: `Re-indexed ${res.reindexed_documents} document(s) across ${res.total_chunks} searchable chunks.`,
      });
      await loadKnowledgeBaseInfo();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Re-index failed.';
      if (msg.toLowerCase().includes('unauthorized') || msg.toLowerCase().includes('expired')) {
        setAdminToken(null);
      }
      setAdminNotice({ type: 'error', text: msg });
    } finally {
      setReindexing(false);
    }
  };

  const voiceAvailable = hasVoiceForLanguage(language);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Hospital Knowledge Assistant
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-1">
            Ask questions answered strictly from indexed hospital guides, department schedules, and patient instructions in English, Telugu, or Hindi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
            <Globe className="w-4 h-4 text-blue-700" />
            <label htmlFor="assistant-lang" className="text-xs font-semibold text-slate-700">
              Language
            </label>
            <select
              id="assistant-lang"
              value={language}
              onChange={(e) => onLanguageChange(e.target.value as SupportedLanguage)}
              className="text-xs font-semibold text-slate-900 bg-transparent focus:outline-none cursor-pointer"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label} ({opt.nativeLabel})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowAdminPanel((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border transition-colors min-h-[40px] cursor-pointer ${
              showAdminPanel
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{showAdminPanel ? 'Hide Admin Knowledge Base' : 'Admin Knowledge Base'}</span>
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl min-h-[40px] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Chat</span>
            </button>
          )}
        </div>
      </div>

      {/* Healthcare Safety Notice */}
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-3 text-xs sm:text-sm text-amber-950">
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <p>
          <strong>Hospital Information Only:</strong> Answers are grounded in verified hospital documents uploaded by authorized staff. This assistant never diagnoses conditions or prescribes medications. For chest pain, breathing trouble, or emergencies, contact hospital staff immediately.
        </p>
      </div>

      {statusError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-red-900">
          <span>{statusError}</span>
          <button
            type="button"
            onClick={loadKnowledgeBaseInfo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {language !== 'en' && !voiceAvailable && (
        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2">
          Note: Your browser OS does not currently report a native {getLanguageLabel(language)} speech synthesis voice. Text answers will display normally; TTS playback will use the closest available browser voice.
        </p>
      )}

      <div className={`grid grid-cols-1 gap-6 items-start ${showAdminPanel ? 'lg:grid-cols-12' : ''}`}>
        {/* Patient RAG Chat Column */}
        <section
          className={`${showAdminPanel ? 'lg:col-span-7' : 'w-full'} rounded-2xl border border-slate-200 bg-white flex flex-col overflow-hidden`}
        >
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-slate-700">
              <BookOpen className="w-4 h-4 text-blue-700" />
              <span className="font-semibold text-slate-900">Document-Grounded Assistant</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {ragStatus ? `${ragStatus.document_count} doc(s), ${ragStatus.chunk_count} chunks` : 'Checking index...'}
              </span>
            </div>

            {ragStatus?.llm && (
              <span className="text-xs text-slate-500">
                {ragStatus.llm.configured
                  ? `LLM: ${ragStatus.llm.active_provider}`
                  : 'LLM key not configured on backend'}
              </span>
            )}
          </div>

          {/* Conversation Window */}
          <div className="p-5 space-y-4 min-h-[380px] max-h-[560px] overflow-y-auto">
            {messages.length === 0 ? (
              <div className="py-6 space-y-5">
                <div className="max-w-xl">
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Ask About Hospital Procedures, Departments & Patient Instructions
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    {documents.length > 0
                      ? `Choose a topic below or type your question in ${getLanguageLabel(language)}. Every grounded answer includes document page citations.`
                      : 'No hospital documents are indexed yet. Open Admin Knowledge Base to upload hospital PDFs or text guides.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {SAMPLE_QUESTIONS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      disabled={asking}
                      onClick={() => handleAsk(sample)}
                      className="text-left p-3.5 rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/50 text-xs sm:text-sm text-slate-800 transition-colors cursor-pointer"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex flex-col ${entry.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-3xl w-full sm:w-auto rounded-2xl p-4 border ${
                      entry.role === 'user'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-slate-50 text-slate-900 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 text-xs opacity-80 mb-1.5">
                      <span className="font-semibold">
                        {entry.role === 'user' ? 'Patient / Visitor' : 'SignCare Hospital Assistant'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {new Date(entry.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    <p className="text-sm sm:text-base whitespace-pre-wrap leading-relaxed">
                      {entry.content}
                    </p>

                    {entry.originalEnglish && (
                      <div className="mt-2.5 pt-2 border-t border-slate-200/80">
                        <button
                          type="button"
                          onClick={() =>
                            setShowEnglishMap((prev) => ({
                              ...prev,
                              [entry.id]: !prev[entry.id],
                            }))
                          }
                          className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                        >
                          {showEnglishMap[entry.id] ? 'Hide English source text' : 'Show English source text'}
                        </button>
                        {showEnglishMap[entry.id] && (
                          <p className="mt-1.5 text-xs text-slate-700 whitespace-pre-wrap">
                            {entry.originalEnglish}
                          </p>
                        )}
                      </div>
                    )}

                    {entry.translationWarning && (
                      <p className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        {entry.translationWarning}
                      </p>
                    )}

                    {entry.role === 'assistant' && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80">
                        <button
                          type="button"
                          onClick={() => handleSpeak(entry)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-white border border-slate-200 hover:bg-blue-50 rounded-lg cursor-pointer"
                        >
                          {speakingId === entry.id ? (
                            <>
                              <Square className="w-3.5 h-3.5" />
                              <span>Stop Audio</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>Listen ({entry.language.toUpperCase()})</span>
                            </>
                          )}
                        </button>
                        {entry.llmLabel && (
                          <span className="text-xs text-slate-500 font-mono">{entry.llmLabel}</span>
                        )}
                      </div>
                    )}

                    {/* Grounded Source References */}
                    {entry.role === 'assistant' && entry.sources && entry.sources.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
                        <p className="text-xs font-semibold text-slate-700">
                          Source References ({entry.sources.length})
                        </p>
                        <div className="space-y-1.5">
                          {entry.sources.map((src, idx) => (
                            <div
                              key={`${src.doc_id}-${src.page}-${idx}`}
                              className="p-2.5 rounded-xl bg-white border border-slate-200 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 font-medium text-slate-900">
                                <span className="inline-flex items-center gap-1.5">
                                  <FileText className="w-3.5 h-3.5 text-blue-700" />
                                  <span>{src.filename}</span>
                                </span>
                                <span className="font-mono text-slate-500 tabular-nums">
                                  Page {src.page} · {(src.score * 100).toFixed(0)}% match
                                </span>
                              </div>
                              <p className="text-slate-600 mt-1 line-clamp-2">{src.excerpt}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {entry.role === 'assistant' && entry.disclaimer && (
                      <p className="mt-2.5 text-[11px] text-slate-500">{entry.disclaimer}</p>
                    )}
                  </div>
                </div>
              ))
            )}

            {asking && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-600 max-w-md">
                Searching hospital documents and verifying grounded answer...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {askError && (
            <div className="mx-5 mb-3 p-3 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-900">
              {askError}
            </div>
          )}

          {/* Question Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAsk();
            }}
            className="p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row gap-3"
          >
            <label htmlFor="assistant-question" className="sr-only">
              Ask a hospital information question
            </label>
            <input
              id="assistant-question"
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              disabled={asking}
              placeholder={`Ask about hospital departments, visiting hours, or preparation (${getLanguageLabel(language)})...`}
              className="flex-1 px-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-2 focus:outline-blue-600 min-h-[44px]"
            />
            <button
              type="submit"
              disabled={asking || !questionInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl transition-colors min-h-[44px] cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{asking ? 'Searching...' : 'Ask Assistant'}</span>
            </button>
          </form>
        </section>

        {/* Authorized Admin Knowledge Base Column */}
        {showAdminPanel && (
          <aside className="lg:col-span-5 space-y-5">
            {/* Storage & Index Diagnostics */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-blue-700" />
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Knowledge Base & Persistence
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={loadKnowledgeBaseInfo}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                  title="Refresh RAG backend status"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingStatus ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {ragStatus ? (
                <div className="text-xs text-slate-600 space-y-1.5">
                  <p>
                    <strong className="text-slate-900">Vector Storage:</strong>{' '}
                    {ragStatus.storage_mode === 'remote_chroma'
                      ? 'External Chroma Server (Persistent)'
                      : ragStatus.persistent_external_configured
                        ? 'Mounted Persistent Disk (/var/data)'
                        : 'Container-local ChromaDB (ephemeral across Render redeploys unless /var/data disk or CHROMA_HOST is attached)'}
                  </p>
                  <p>
                    <strong className="text-slate-900">Embeddings:</strong>{' '}
                    {ragStatus.embedding?.provider} ({ragStatus.embedding?.model})
                  </p>
                  <p>
                    <strong className="text-slate-900">Indexed Totals:</strong>{' '}
                    {ragStatus.document_count} file(s), {ragStatus.chunk_count} chunk(s)
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Status unavailable until backend responds.</p>
              )}
            </div>

            {/* Admin Auth Gate + Document Controls */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              {!adminToken ? (
                <form onSubmit={handleAdminSetupOrLogin} className="space-y-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">
                      {adminAuth?.needs_first_run_setup
                        ? 'First-Run Admin Setup'
                        : 'Authorized Admin Sign-In'}
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      {adminAuth?.needs_first_run_setup
                        ? 'Create a one-time hospital knowledge administrator passcode (minimum 8 characters). Only authorized staff can upload or delete documents.'
                        : 'Enter the hospital knowledge administrator passcode to upload, delete, or re-index documents.'}
                    </p>
                  </div>

                  <div>
                    <label htmlFor="admin-passcode" className="block text-xs font-medium text-slate-700 mb-1">
                      Admin Passcode
                    </label>
                    <input
                      id="admin-passcode"
                      type="password"
                      value={passcodeInput}
                      onChange={(e) => setPasscodeInput(e.target.value)}
                      autoComplete="current-password"
                      placeholder="Enter administrator passcode"
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-2 focus:outline-blue-600"
                    />
                  </div>

                  {adminAuth?.needs_first_run_setup && (
                    <div>
                      <label htmlFor="admin-passcode-confirm" className="block text-xs font-medium text-slate-700 mb-1">
                        Confirm Passcode
                      </label>
                      <input
                        id="admin-passcode-confirm"
                        type="password"
                        value={confirmPasscodeInput}
                        onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                        autoComplete="new-password"
                        placeholder="Re-enter administrator passcode"
                        className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-2 focus:outline-blue-600"
                      />
                    </div>
                  )}

                  {authError && <p className="text-xs text-red-700">{authError}</p>}

                  <button
                    type="submit"
                    disabled={authSubmitting || !ragStatus}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-xl transition-colors min-h-[44px] cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    <span>
                      {authSubmitting
                        ? 'Verifying...'
                        : adminAuth?.needs_first_run_setup
                          ? 'Create Admin Passcode & Sign In'
                          : 'Unlock Document Management'}
                    </span>
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <div>
                      <p className="text-xs font-semibold text-emerald-700">
                        Signed in as Knowledge Admin
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Session held in memory only for this tab.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAdminToken(null)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>

                  {/* Upload Document Form */}
                  <form onSubmit={handleUploadDocument} className="space-y-3">
                    <div>
                      <label htmlFor="doc-category" className="block text-xs font-medium text-slate-700 mb-1">
                        Document Category
                      </label>
                      <select
                        id="doc-category"
                        value={uploadCategory}
                        onChange={(e) => setUploadCategory(e.target.value)}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-2 focus:outline-blue-600"
                      >
                        {DOCUMENT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="doc-file" className="block text-xs font-medium text-slate-700 mb-1">
                        Hospital PDF or TXT Guide (Max 10 MB)
                      </label>
                      <input
                        ref={fileInputRef}
                        id="doc-file"
                        type="file"
                        accept=".pdf,.txt,application/pdf,text/plain"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                        className="block w-full text-xs text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={uploading || !selectedFile}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl min-h-[42px] cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        <span>{uploading ? 'Indexing...' : 'Upload & Index'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={reindexing || documents.length === 0}
                        onClick={handleReindex}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-xl min-h-[42px] cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${reindexing ? 'animate-spin' : ''}`} />
                        <span>Re-index</span>
                      </button>
                    </div>
                  </form>

                  {adminNotice && (
                    <p
                      className={`text-xs px-3 py-2 rounded-lg border ${
                        adminNotice.type === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-red-50 border-red-200 text-red-900'
                      }`}
                    >
                      {adminNotice.text}
                    </p>
                  )}

                  {/* Document Inventory */}
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <h3 className="text-xs font-semibold text-slate-700">
                      Indexed Documents ({documents.length})
                    </h3>
                    {documents.length > 0 ? (
                      <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                        {documents.map((doc) => (
                          <div
                            key={doc.doc_id}
                            className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {doc.filename}
                              </p>
                              <p className="text-[11px] text-slate-600 mt-0.5">
                                {doc.category} · {doc.page_count}p · {doc.chunk_count} chunks
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={deletingId === doc.doc_id}
                              onClick={() => handleDeleteDocument(doc)}
                              className="p-1.5 text-red-600 hover:bg-red-100 rounded-lg shrink-0 cursor-pointer"
                              aria-label={`Delete ${doc.filename}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">
                        No documents indexed yet. Upload a hospital PDF or TXT file above.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
