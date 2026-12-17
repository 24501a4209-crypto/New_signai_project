import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Link2, RefreshCw } from 'lucide-react';
import {
  getConfiguredInferenceBaseUrl,
  getSavedRuntimeBackendUrl,
  saveRuntimeBackendUrl,
} from '../services/inferenceApi';
import { AppPage, InferenceHealth } from '../types/communication';

interface ModelStatusNoticeProps {
  health: InferenceHealth;
  checking: boolean;
  onRefresh: () => void;
  onOpenHelp: (page: AppPage) => void;
}

export const ModelStatusNotice: React.FC<ModelStatusNoticeProps> = ({
  health,
  checking,
  onRefresh,
  onOpenHelp,
}) => {
  const [editingUrl, setEditingUrl] = useState(false);
  const [draftUrl, setDraftUrl] = useState(() => getSavedRuntimeBackendUrl() || getConfiguredInferenceBaseUrl());
  const [urlValidationError, setUrlValidationError] = useState<string | null>(null);

  const handleSaveUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftUrl.trim();
    if (
      trimmed &&
      typeof window !== 'undefined' &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1' &&
      /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(trimmed)
    ) {
      setUrlValidationError('A publicly hosted frontend cannot connect to localhost. Enter your public HTTPS backend URL.');
      return;
    }
    setUrlValidationError(null);
    saveRuntimeBackendUrl(trimmed);
    setEditingUrl(false);
    onRefresh();
  };

  if (health.model_loaded) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 text-sm text-emerald-950">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" />
          <div>
            <span className="font-semibold">PyTorch SignRecognizer Active</span>
            <span className="text-emerald-800 ml-2">
              {health.num_classes ?? 24} medical ISL classes · {health.seq_len ?? 60} frames ·{' '}
              {health.feature_dim ?? 1662} MediaPipe features · Device {String(health.device || 'cpu').toUpperCase()}
              {health.backend_url ? ` · ${health.backend_url}` : ''}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
          <span>Verify</span>
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3.5 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 text-sm text-amber-950">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">
              {health.reachable
                ? 'PyTorch Server Connected — Checkpoint sign_recognizer_best.pth Not Loaded'
                : health.status === 'unconfigured'
                  ? 'PyTorch Inference Backend Not Connected'
                  : 'PyTorch Inference Backend Offline'}
            </p>
            <p className="text-amber-900 mt-0.5 leading-relaxed">
              {health.error ||
                'Real-time MediaPipe 1662-D landmark extraction runs in your browser. Deploy backend/app.py with sign_recognizer_best.pth and configure VITE_INFERENCE_API_URL.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setDraftUrl(getSavedRuntimeBackendUrl() || getConfiguredInferenceBaseUrl());
              setUrlValidationError(null);
              setEditingUrl((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{editingUrl ? 'Close URL' : 'Connect Backend URL'}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenHelp('help')}
            className="px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap cursor-pointer"
          >
            Docker Setup
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
        </div>
      </div>

      {editingUrl && (
        <form onSubmit={handleSaveUrl} className="pt-2 border-t border-amber-200/80 space-y-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <label htmlFor="runtime-backend-url" className="sr-only">
              Deployed PyTorch Inference Backend URL
            </label>
            <input
              id="runtime-backend-url"
              type="url"
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              placeholder="https://your-signcare-inference.run.app"
              className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-amber-300 rounded-lg focus:outline-2 focus:outline-blue-600"
            />
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap cursor-pointer"
            >
              Save & Test Connection
            </button>
            {getSavedRuntimeBackendUrl() && (
              <button
                type="button"
                onClick={() => {
                  saveRuntimeBackendUrl('');
                  setDraftUrl('');
                  setEditingUrl(false);
                  onRefresh();
                }}
                className="px-3 py-2 text-xs font-medium text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 whitespace-nowrap cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
          {urlValidationError && <p className="text-xs text-red-700">{urlValidationError}</p>}
        </form>
      )}
    </div>
  );
};
