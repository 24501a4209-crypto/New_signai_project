import React from 'react';
import { Accessibility, Camera, Mic, Server } from 'lucide-react';
import { speakText } from '../services/speech';
import { AccessibilitySettings } from '../types/communication';

interface HelpAccessibilityPageProps {
  a11y: AccessibilitySettings;
  onUpdateA11y: (patch: Partial<AccessibilitySettings>) => void;
}

export const HelpAccessibilityPage: React.FC<HelpAccessibilityPageProps> = ({
  a11y,
  onUpdateA11y,
}) => {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
          Help & Accessibility Settings
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mt-1">
          Customize text legibility, high-contrast display, automatic speech playback, and review device permissions or backend deployment steps.
        </p>
      </div>

      {/* Interactive Accessibility Preferences */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6">
        <div className="flex items-center gap-2.5">
          <Accessibility className="w-5 h-5 text-blue-700" />
          <h2 className="font-display text-lg font-bold text-slate-900">
            Clinical Display & Audio Preferences
          </h2>
        </div>

        <div className="divide-y divide-slate-100">
          <div className="py-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">Large Clinical Text Scale</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Increases base font size across patient captions and navigation controls.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={a11y.largeText}
              onClick={() => onUpdateA11y({ largeText: !a11y.largeText })}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                a11y.largeText
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {a11y.largeText ? 'Enabled' : 'Disabled'}
            </button>
          </div>

          <div className="py-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">High-Contrast Borders</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Strengthens border contrast for low-vision readability in bright wards.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={a11y.highContrast}
              onClick={() => onUpdateA11y({ highContrast: !a11y.highContrast })}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                a11y.highContrast
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {a11y.highContrast ? 'Enabled' : 'Disabled'}
            </button>
          </div>

          <div className="py-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">Auto-Speak Recognized Patient Signs</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Automatically plays Text-to-Speech when a stabilized patient sign or sentence arrives.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={a11y.autoSpeakPatientSigns}
              onClick={() => onUpdateA11y({ autoSpeakPatientSigns: !a11y.autoSpeakPatientSigns })}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                a11y.autoSpeakPatientSigns
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {a11y.autoSpeakPatientSigns ? 'Enabled' : 'Disabled'}
            </button>
          </div>

          <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <label htmlFor="tts-rate" className="text-sm font-semibold text-slate-900">
                Text-to-Speech Playback Speed
              </label>
              <p className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
                Current rate: {a11y.speechRate.toFixed(2)}×
              </p>
            </div>
            <div className="flex items-center gap-3">
              <input
                id="tts-rate"
                type="range"
                min="0.7"
                max="1.3"
                step="0.05"
                value={a11y.speechRate}
                onChange={(e) => onUpdateA11y({ speechRate: Number(e.target.value) })}
                className="w-36 accent-blue-700"
              />
              <button
                type="button"
                onClick={() =>
                  speakText('SignCare AI audio playback test at current speed.', {
                    rate: a11y.speechRate,
                  })
                }
                className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
              >
                Test Voice
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Camera & Microphone Troubleshooting */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-2.5">
          <div className="flex items-center gap-2 text-blue-700">
            <Camera className="w-5 h-5" />
            <h3 className="font-display text-base font-bold text-slate-900">Camera Permissions</h3>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Ensure your browser allows camera access for this site over HTTPS. Position the signer’s torso, head, and both hands clearly within the frame under steady lighting so MediaPipe Holistic detects all 1,662 landmarks accurately.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-2.5">
          <div className="flex items-center gap-2 text-blue-700">
            <Mic className="w-5 h-5" />
            <h3 className="font-display text-base font-bold text-slate-900">Microphone Speech Recognition</h3>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Doctor Speech-to-Text uses the browser Web Speech API (best supported in Chrome, Edge, and Safari). If a hospital workstation lacks microphone hardware or speech API support, use the manual caption input or quick clinical phrases.
          </p>
        </div>
      </section>

      {/* PyTorch Backend Setup Instructions */}
      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-6 space-y-4">
        <div className="flex items-center gap-2 text-slate-900">
          <Server className="w-5 h-5 text-blue-700" />
          <h2 className="font-display text-lg font-bold">
            Deploying the PyTorch Inference Backend (<code className="font-mono text-sm">sign_recognizer_best.pth</code>)
          </h2>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">
          Google AI Studio’s Node container cannot install PyTorch, OpenCV, or MediaPipe Python packages. Deploy <code className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-slate-200">backend/Dockerfile</code> externally (Cloud Run, Railway, Render, or Docker) with the included <code className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-slate-200">backend/sign_recognizer_best.pth</code> checkpoint, then configure <code className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-slate-200">VITE_INFERENCE_API_URL</code> or paste the HTTPS URL into Connect Backend URL.
        </p>
        <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
{`# 1. backend/sign_recognizer_best.pth is ready inside backend/
cd backend
docker build -t signcare-inference .
docker run -p 5020:5020 -e CORS_ORIGINS="*" signcare-inference

# 2. Configure the public HTTPS URL on your frontend build or Web server:
VITE_INFERENCE_API_URL="https://your-signcare-inference.run.app"
INFERENCE_BACKEND_URL="https://your-signcare-inference.run.app"`}
        </pre>
      </section>
    </div>
  );
};
