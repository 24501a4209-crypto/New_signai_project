import React, { useMemo, useState } from 'react';
import { Download, Search, Trash2, Volume2 } from 'lucide-react';
import { speakText } from '../services/speech';
import { getLanguageLabel } from '../services/translationApi';
import { AccessibilitySettings, CommunicationMessage } from '../types/communication';

interface HistoryPageProps {
  messages: CommunicationMessage[];
  onClearAll: () => void;
  a11y: AccessibilitySettings;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({ messages, onClearAll, a11y }) => {
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'patient' | 'doctor'>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...messages]
      .reverse()
      .filter((m) => {
        const matchesRole = roleFilter === 'all' || m.senderRole === roleFilter;
        const matchesQuery =
          !q ||
          m.text.toLowerCase().includes(q) ||
          (m.translatedText && m.translatedText.toLowerCase().includes(q)) ||
          m.roomId.toLowerCase().includes(q) ||
          (m.glosses && m.glosses.some((g) => g.toLowerCase().includes(q)));
        return matchesRole && matchesQuery;
      });
  }, [messages, query, roleFilter]);

  const handleExportTxt = () => {
    const lines = filtered.map((m) => {
      const ts = new Date(m.timestamp).toLocaleString();
      const speaker = m.senderRole === 'patient' ? 'PATIENT' : 'DOCTOR';
      const conf = m.confidence !== undefined ? ` (${(m.confidence * 100).toFixed(1)}%)` : '';
      const trans = m.translatedText
        ? ` | Translation [${m.translatedLanguage || 'translated'}]: ${m.translatedText}`
        : '';
      return `[${ts}] [${m.roomId}] ${speaker}${conf}: ${m.text}${trans}`;
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `signcare-transcript-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Communication History
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-1">
            Review, replay aloud, or export recognized patient signs and clinician transcripts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportTxt}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 text-blue-700" />
            <span>Export Transcript</span>
          </button>

          {!confirmClear ? (
            <button
              type="button"
              disabled={messages.length === 0}
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear History</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 px-3 py-1.5 rounded-xl">
              <span className="text-xs font-medium text-red-900">Delete all {messages.length} entries?</span>
              <button
                type="button"
                onClick={() => {
                  onClearAll();
                  setConfirmClear(false);
                }}
                className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="history-search" className="sr-only">
            Search transcripts
          </label>
          <input
            id="history-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by message, sign gloss, or room..."
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-2 focus:outline-blue-600"
          />
        </div>

        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Messages' },
              { id: 'patient', label: 'Patient Signs' },
              { id: 'doctor', label: 'Doctor Speech' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id)}
              className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                roleFilter === tab.id
                  ? 'bg-blue-700 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table / List */}
      {filtered.length > 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-200">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span
                    className={`font-semibold ${
                      item.senderRole === 'patient' ? 'text-blue-700' : 'text-slate-900'
                    }`}
                  >
                    {item.senderRole === 'patient' ? 'Patient' : 'Doctor'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{item.roomId}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {new Date(item.timestamp).toLocaleString()}
                  </span>
                  {item.confidence !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {(item.confidence * 100).toFixed(1)}% confidence
                      </span>
                    </>
                  )}
                </div>
                <p className="text-base font-medium text-slate-900">{item.text}</p>
                {item.translatedText && (
                  <p className="text-sm font-semibold text-blue-800">
                    [{getLanguageLabel(item.translatedLanguage)}] {item.translatedText}
                  </p>
                )}
                {item.glosses && item.glosses.length > 0 && (
                  <p className="text-xs text-slate-500">
                    Glosses: {item.glosses.join(' · ')}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() =>
                  speakText(item.translatedText || item.text, {
                    rate: a11y.speechRate,
                    lang: item.translatedText
                      ? item.translatedLanguage || 'en'
                      : item.originalLanguage || 'en',
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg shrink-0 self-start sm:self-center cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Speak</span>
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900">
            No communication records yet
          </p>
          <p className="text-sm text-slate-600 mt-1">
            Messages from Live Sign Recognition, Patient Hub, and Doctor Speech-to-Text are saved here automatically.
          </p>
        </div>
      )}
    </div>
  );
};
