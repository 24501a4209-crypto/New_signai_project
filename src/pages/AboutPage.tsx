import React from 'react';
import { RefreshCw } from 'lucide-react';
import { ModelStatusNotice } from '../components/ModelStatusNotice';
import { MODEL_CLASSES } from '../data/signs';
import { AppPage, InferenceHealth } from '../types/communication';

interface AboutPageProps {
  inferenceHealth: InferenceHealth;
  checkingHealth: boolean;
  onRefreshHealth: () => void;
  onNavigate: (page: AppPage) => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({
  inferenceHealth,
  checkingHealth,
  onRefreshHealth,
  onNavigate,
}) => {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
      <section>
        <p className="text-sm font-medium text-blue-700">Clinical AI Architecture</p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 mt-2 text-balance">
          About SignCare AI
        </h1>
        <p className="mt-4 text-base sm:text-lg text-slate-600 leading-relaxed">
          SignCare AI bridges the clinical communication gap between deaf or non-verbal patients and hospital staff. Rather than replacing clinical judgment, it translates Indian Sign Language (ISL) medical gestures into text and spoken audio while converting spoken clinician guidance into readable captions.
        </p>
      </section>

      <ModelStatusNotice
        health={inferenceHealth}
        checking={checkingHealth}
        onRefresh={onRefreshHealth}
        onOpenHelp={onNavigate}
      />

      {/* Architecture Specs Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-t border-b border-slate-200 py-6">
        <div>
          <p className="text-xs font-medium text-slate-500">Model Architecture</p>
          <p className="font-display text-lg font-bold text-slate-900 mt-1">Bi-LSTM + Soft-Attention</p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Input Tensor Shape</p>
          <p className="font-mono text-lg font-semibold text-slate-900 mt-1 tabular-nums">(B, 60, 1662)</p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Checkpoint File</p>
          <p className="font-mono text-sm font-semibold text-slate-900 mt-1.5">sign_recognizer_best.pth</p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Test Evaluation</p>
          <p className="font-mono text-lg font-semibold text-slate-900 mt-1 tabular-nums">92.14% · 0.91 F1</p>
        </div>
      </section>

      {/* Detailed Pipeline Breakdown */}
      <section className="space-y-6">
        <h2 className="font-display text-2xl font-bold text-slate-900">
          Pretrained Model & Inference Pipeline
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-2.5">
            <p className="text-xs font-semibold text-blue-700">01. Landmark Extraction</p>
            <h3 className="font-display text-lg font-bold text-slate-900">
              MediaPipe Holistic 1,662-D Feature Vector
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Every video frame is processed identically to training: 33 Pose landmarks (x, y, z, visibility = 132), 468 Face landmarks (x, y, z = 1,404), 21 Left Hand landmarks (63), and 21 Right Hand landmarks (63) concatenated as raw float32 coordinates.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-2.5">
            <p className="text-xs font-semibold text-blue-700">02. Temporal Modeling</p>
            <h3 className="font-display text-lg font-bold text-slate-900">
              60-Frame Sequence & Soft Attention
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              A 1-layer Bidirectional LSTM (hidden size 128, output 256) processes the 60-frame window, followed by a learned soft-attention layer, LayerNorm, ReLU, 0.4 Dropout, and a 24-class linear classifier trained on the INCLUDE-24 Medical Modified dataset.
            </p>
          </div>
        </div>
      </section>

      {/* Live Server Diagnostics */}
      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Live PyTorch Backend Diagnostics
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Real-time status reported by the Flask inference server health check.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshHealth}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
            <span>Refresh Diagnostics</span>
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm pt-2">
          <div>
            <dt className="text-xs text-slate-500">Backend Reachable</dt>
            <dd className="font-mono font-medium text-slate-900 mt-0.5">
              {inferenceHealth.reachable ? 'Yes' : 'No'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Checkpoint Loaded</dt>
            <dd className="font-mono font-medium text-slate-900 mt-0.5">
              {inferenceHealth.model_loaded ? 'Loaded' : 'Not Loaded'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Execution Device</dt>
            <dd className="font-mono font-medium text-slate-900 mt-0.5">
              {String(inferenceHealth.device || 'Unavailable').toUpperCase()}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Supported Classes</dt>
            <dd className="font-mono font-medium text-slate-900 mt-0.5 tabular-nums">
              {inferenceHealth.num_classes ?? MODEL_CLASSES.length}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-slate-500">Configured Endpoint / Error</dt>
            <dd className="font-mono text-xs text-slate-700 mt-0.5 break-all">
              {inferenceHealth.error || inferenceHealth.backend_url || '/api/inference/*'}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
};
