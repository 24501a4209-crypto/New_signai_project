import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { AppPage } from '../types/communication';

interface NavbarProps {
  currentPage: AppPage;
  onNavigate: (page: AppPage) => void;
}

const PRIMARY_LINKS: Array<{ page: AppPage; label: string }> = [
  { page: 'patient', label: 'Patient' },
  { page: 'doctor', label: 'Doctor' },
  { page: 'assistant', label: 'Assistant' },
  { page: 'reference', label: 'Sign Reference' },
  { page: 'history', label: 'History' },
  { page: 'about', label: 'About' },
];

export const Navbar: React.FC<NavbarProps> = ({ currentPage, onNavigate }) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleNav = (page: AppPage) => {
    onNavigate(page);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => handleNav('landing')}
          className="font-display text-xl font-bold tracking-tight text-slate-900 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 rounded"
        >
          SignCare AI
        </button>

        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
          {PRIMARY_LINKS.map((item) => {
            const active =
              currentPage === item.page ||
              (item.page === 'patient' && currentPage === 'recognize') ||
              (item.page === 'doctor' && currentPage === 'speech');
            return (
              <button
                key={item.page}
                type="button"
                onClick={() => handleNav(item.page)}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 ${
                  active
                    ? 'text-blue-700 border-blue-700'
                    : 'text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleNav('recognize')}
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            Live Camera
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1">
          {[
            { page: 'landing' as AppPage, label: 'Home' },
            { page: 'patient' as AppPage, label: 'Patient Dashboard' },
            { page: 'recognize' as AppPage, label: 'Live Sign Recognition' },
            { page: 'doctor' as AppPage, label: 'Doctor Dashboard' },
            { page: 'speech' as AppPage, label: 'Speech-to-Text' },
            { page: 'assistant' as AppPage, label: 'Healthcare Assistant' },
            { page: 'reference' as AppPage, label: 'Medical Sign Reference' },
            { page: 'history' as AppPage, label: 'Communication History' },
            { page: 'about' as AppPage, label: 'About SignCare AI' },
            { page: 'help' as AppPage, label: 'Help & Accessibility' },
          ].map((item) => (
            <button
              key={item.page}
              type="button"
              onClick={() => handleNav(item.page)}
              className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium min-h-[44px] transition-colors cursor-pointer ${
                currentPage === item.page
                  ? 'bg-blue-50 text-blue-800 font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </header>
  );
};
