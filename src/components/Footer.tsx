import React from 'react';
import { AppPage } from '../types/communication';

interface FooterProps {
  onNavigate: (page: AppPage) => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
  return (
    <footer className="border-t border-slate-200 bg-slate-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div>
          <p className="font-display text-base font-bold text-slate-900">SignCare AI</p>
          <p className="text-sm text-slate-600 mt-1">
            Two-way clinical communication for Indian Sign Language users and healthcare teams.
          </p>
        </div>

        <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-600">
          <button type="button" onClick={() => onNavigate('patient')} className="hover:text-blue-700 cursor-pointer">
            Patient Hub
          </button>
          <button type="button" onClick={() => onNavigate('doctor')} className="hover:text-blue-700 cursor-pointer">
            Doctor Hub
          </button>
          <button type="button" onClick={() => onNavigate('assistant')} className="hover:text-blue-700 cursor-pointer">
            Healthcare Assistant
          </button>
          <button type="button" onClick={() => onNavigate('reference')} className="hover:text-blue-700 cursor-pointer">
            24 Sign Dictionary
          </button>
          <button type="button" onClick={() => onNavigate('history')} className="hover:text-blue-700 cursor-pointer">
            Transcript History
          </button>
          <button type="button" onClick={() => onNavigate('about')} className="hover:text-blue-700 cursor-pointer">
            Architecture
          </button>
          <button type="button" onClick={() => onNavigate('help')} className="hover:text-blue-700 cursor-pointer">
            Help & Accessibility
          </button>
        </nav>
      </div>
    </footer>
  );
};
