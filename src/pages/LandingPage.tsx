import React, { useState } from 'react';
import { ArrowRight, BookOpen, Camera, Mic, Volume2 } from 'lucide-react';
import { MEDICAL_SIGNS } from '../data/signs';
import { AppPage } from '../types/communication';

interface LandingPageProps {
  onNavigate: (page: AppPage) => void;
  onOpenSign?: (signLabel: string) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigate, onOpenSign }) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [patientImgFailed, setPatientImgFailed] = useState(false);
  const [doctorImgFailed, setDoctorImgFailed] = useState(false);

  return (
    <div className="bg-white">
      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-16 lg:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-sm font-medium text-blue-700 mb-3">
              Clinical Accessibility · Indian Sign Language & Speech Bridge
            </p>
            <h1
              className="font-display font-bold tracking-tight text-slate-900 leading-[1.12] text-balance"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.35rem)' }}
            >
              Clear two-way hospital communication without barriers.
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
              SignCare AI translates patients’ sign language gestures into readable text and spoken audio using a trained PyTorch Bi-LSTM model, while transcribing clinicians’ spoken words into clear on-screen captions.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate('recognize')}
                className="inline-flex items-center gap-2.5 px-6 py-3.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors min-h-[48px] whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                <Camera className="w-4 h-4" />
                <span>Start Patient Sign Camera</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('doctor')}
                className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors min-h-[48px] whitespace-nowrap cursor-pointer"
              >
                <Mic className="w-4 h-4 text-blue-700" />
                <span>Open Doctor Console</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] lg:min-h-[420px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 relative">
              {!heroImgFailed ? (
                <img
                  src="/src/assets/images/hero_hospital_bridge_1797447406497.jpg"
                  alt="Physician and patient communicating clearly across a modern clinical consultation desk"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-blue-50 to-slate-100">
                  <Camera className="w-10 h-10 text-blue-700 mb-3" />
                  <p className="font-display font-semibold text-slate-900">SignCare AI Clinical Bridge</p>
                  <p className="text-sm text-slate-600 mt-1">Real-time patient signing & physician speech transcription</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Verification Strip */}
        <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-b border-slate-200 py-6">
          <div>
            <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">24</p>
            <p className="text-sm text-slate-600 mt-1">Medical ISL sign classes</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">1,662</p>
            <p className="text-sm text-slate-600 mt-1">Holistic landmarks per frame</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">60</p>
            <p className="text-sm text-slate-600 mt-1">Frame temporal sequence window</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">92.14%</p>
            <p className="text-sm text-slate-600 mt-1">Bi-LSTM attention test accuracy</p>
          </div>
        </div>
      </section>

      {/* Two-Way Clinical Workflows */}
      <section className="bg-slate-50 border-t border-b border-slate-200 py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 text-balance">
              Designed for both sides of the clinical consultation.
            </h2>
            <p className="mt-2.5 text-slate-600">
              Synchronized over real-time consultation rooms so a patient’s signs and a doctor’s spoken instructions stay together in one shared transcript.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
            {/* Patient Card */}
            <article className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
              <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                {!patientImgFailed ? (
                  <img
                    src="/src/assets/images/patient_signing_studio_1797447407850.jpg"
                    alt="Patient using sign language in front of a medical camera tablet"
                    referrerPolicy="no-referrer"
                    onError={() => setPatientImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-blue-50">
                    <Camera className="w-10 h-10 text-blue-700" />
                  </div>
                )}
              </div>
              <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-medium text-blue-700">01 · Patient Communication</p>
                  <h3 className="font-display text-xl font-bold text-slate-900 mt-1.5">
                    Live Sign Recognition & Voice Synthesis
                  </h3>
                  <p className="text-sm sm:text-base text-slate-600 mt-2.5 leading-relaxed">
                    Captures webcam frames with MediaPipe Holistic landmark tracking, classifies 60-frame sequences with the trained PyTorch model, and speaks recognized medical statements aloud for clinicians.
                  </p>
                </div>
                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onNavigate('patient')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
                  >
                    <span>Patient Dashboard</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('recognize')}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Launch Camera</span>
                  </button>
                </div>
              </div>
            </article>

            {/* Doctor Card */}
            <article className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
              <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                {!doctorImgFailed ? (
                  <img
                    src="/src/assets/images/doctor_consultation_desk_1797447408198.jpg"
                    alt="Doctor speaking clearly at a modern clinical desk"
                    referrerPolicy="no-referrer"
                    onError={() => setDoctorImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-blue-50">
                    <Mic className="w-10 h-10 text-blue-700" />
                  </div>
                )}
              </div>
              <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-medium text-blue-700">02 · Clinician Communication</p>
                  <h3 className="font-display text-xl font-bold text-slate-900 mt-1.5">
                    Real-Time Speech-to-Text Captions
                  </h3>
                  <p className="text-sm sm:text-base text-slate-600 mt-2.5 leading-relaxed">
                    Listens to the doctor’s voice via microphone speech recognition, renders large high-contrast instructions immediately on the patient’s screen, and supports one-tap audio replay.
                  </p>
                </div>
                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onNavigate('doctor')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                  >
                    <span>Doctor Dashboard</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('speech')}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                  >
                    <Mic className="w-4 h-4" />
                    <span>Open Speech Console</span>
                  </button>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* Supported Vocabulary Preview */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">
              Verified 24-Sign Medical Vocabulary
            </h2>
            <p className="text-sm sm:text-base text-slate-600 mt-1">
              Every sign class below maps directly to the output layer of <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">sign_recognizer_best.pth</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reference')}
            className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap cursor-pointer"
          >
            <BookOpen className="w-4 h-4" />
            <span>Explore Full Sign Dictionary</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          {MEDICAL_SIGNS.map((sign) => (
            <button
              key={sign.label}
              type="button"
              onClick={() => (onOpenSign ? onOpenSign(sign.label) : onNavigate('reference'))}
              className="text-left p-3.5 rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-semibold text-slate-900">{sign.label}</span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">#{String(sign.index + 1).padStart(2, '0')}</span>
              </div>
              <p className="text-xs text-slate-500 mt-1 truncate">{sign.category}</p>
            </button>
          ))}
        </div>

        <div className="mt-12 rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <Volume2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900">
                Accessibility & Clinical Deployment Ready
              </h3>
              <p className="text-sm text-slate-600 mt-1 max-w-2xl">
                Toggle large clinical typography, high-contrast surfaces, automatic speech playback, or inspect the PyTorch inference deployment guide.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('help')}
              className="px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Help & Accessibility
            </button>
            <button
              type="button"
              onClick={() => onNavigate('about')}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Model Architecture
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
