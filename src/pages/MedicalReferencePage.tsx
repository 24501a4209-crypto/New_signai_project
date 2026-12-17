import React, { useEffect, useMemo, useState } from 'react';
import { Camera, Search, Volume2 } from 'lucide-react';
import { MEDICAL_SIGNS } from '../data/signs';
import { speakText } from '../services/speech';
import { AccessibilitySettings, SignCategory } from '../types/communication';

interface MedicalReferencePageProps {
  a11y: AccessibilitySettings;
  initialQuery?: string;
  onOpenCamera?: () => void;
}

const CATEGORIES: Array<'All' | SignCategory> = [
  'All',
  'Clinical Roles & Places',
  'Symptoms & Health State',
  'Family & People',
  'Severity & Billing',
];

export const MedicalReferencePage: React.FC<MedicalReferencePageProps> = ({
  a11y,
  initialQuery = '',
  onOpenCamera,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<'All' | SignCategory>('All');

  useEffect(() => {
    setQuery(initialQuery);
    if (initialQuery) {
      setCategory('All');
    }
  }, [initialQuery]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MEDICAL_SIGNS.filter((sign) => {
      const matchesCat = category === 'All' || sign.category === category;
      const matchesQuery =
        !q ||
        sign.label.toLowerCase().includes(q) ||
        sign.meaning.toLowerCase().includes(q) ||
        sign.clinicalExample.toLowerCase().includes(q) ||
        sign.gestureGuide.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [category, query]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Hospital Sign Language Reference
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-1">
            All 24 Indian Sign Language classes supported by <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">sign_recognizer_best.pth</code> with clinical meanings and gesture guides.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xs font-mono text-slate-500 tabular-nums">
            Showing {filtered.length} of {MEDICAL_SIGNS.length} model classes
          </p>
          {onOpenCamera && (
            <button
              type="button"
              onClick={onOpenCamera}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Practice on Camera</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Category Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="sign-search" className="sr-only">
            Search medical signs
          </label>
          <input
            id="sign-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by sign, symptom, or hospital meaning..."
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-2 focus:outline-blue-600"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sign Cards Grid */}
      {filtered.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((sign) => (
            <article
              key={sign.label}
              className="rounded-2xl border border-slate-200 bg-white p-6 flex flex-col justify-between hover:border-blue-300 transition-colors"
            >
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-display text-xl font-bold text-slate-900">{sign.label}</h2>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    Class #{String(sign.index).padStart(2, '0')}
                  </span>
                </div>

                <p className="text-xs text-blue-700 font-medium mt-1">{sign.category}</p>

                <p className="text-sm text-slate-700 mt-3 leading-relaxed">{sign.meaning}</p>

                <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Gesture Guide</p>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{sign.gestureGuide}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Clinical Example</p>
                    <p className="text-xs text-slate-800 italic mt-0.5">“{sign.clinicalExample}”</p>
                  </div>
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => speakText(sign.label, { rate: a11y.speechRate })}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-blue-700 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Speak Word</span>
                </button>
                <button
                  type="button"
                  onClick={() => speakText(sign.clinicalExample, { rate: a11y.speechRate })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Speak Example</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900">
            No matching signs found
          </p>
          <p className="text-sm text-slate-600 mt-1">
            Try clearing your search filter to view all 24 signs supported by the pretrained model.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategory('All');
            }}
            className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
          >
            Show All 24 Signs
          </button>
        </div>
      )}
    </div>
  );
};
