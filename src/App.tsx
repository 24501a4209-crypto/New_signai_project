import { useCallback, useEffect, useState } from 'react';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { WorkspaceSubnav } from './components/WorkspaceSubnav';
import { useCommunicationStore } from './hooks/useCommunicationStore';
import { AboutPage } from './pages/AboutPage';
import { DoctorDashboard } from './pages/DoctorDashboard';
import { HealthcareAssistantPage } from './pages/HealthcareAssistantPage';
import { HelpAccessibilityPage } from './pages/HelpAccessibilityPage';
import { HistoryPage } from './pages/HistoryPage';
import { LandingPage } from './pages/LandingPage';
import { LiveRecognitionPage } from './pages/LiveRecognitionPage';
import { MedicalReferencePage } from './pages/MedicalReferencePage';
import { PatientDashboard } from './pages/PatientDashboard';
import { SpeechToTextPage } from './pages/SpeechToTextPage';
import { AppPage } from './types/communication';

const VALID_PAGES: AppPage[] = [
  'landing',
  'patient',
  'doctor',
  'recognize',
  'speech',
  'assistant',
  'reference',
  'history',
  'about',
  'help',
];

function getInitialPage(): AppPage {
  if (typeof window === 'undefined') return 'landing';
  const hash = window.location.hash.replace('#', '') as AppPage;
  return VALID_PAGES.includes(hash) ? hash : 'landing';
}

export default function App() {
  const [currentPage, setCurrentPage] = useState<AppPage>(getInitialPage);
  const [referenceFilter, setReferenceFilter] = useState<string>('');
  const store = useCommunicationStore();

  const navigate = useCallback(
    (page: AppPage, options?: { signQuery?: string }) => {
      if (options?.signQuery !== undefined) {
        setReferenceFilter(options.signQuery);
      } else if (page !== 'reference') {
        setReferenceFilter('');
      }
      setCurrentPage(page);
      window.location.hash = page === 'landing' ? '' : page;
      window.scrollTo({ top: 0, behavior: 'smooth' });

      if (page === 'patient' || page === 'recognize') {
        store.setRole('patient');
      } else if (page === 'doctor' || page === 'speech') {
        store.setRole('doctor');
      }
    },
    [store]
  );

  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash.replace('#', '') as AppPage;
      setCurrentPage(VALID_PAGES.includes(hash) ? hash : 'landing');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      <Navbar currentPage={currentPage} onNavigate={navigate} />

      {currentPage !== 'landing' && (
        <WorkspaceSubnav
          currentPage={currentPage}
          onNavigate={navigate}
          roomId={store.roomId}
          onRoomChange={store.setRoomId}
          socketConnected={store.socketConnected}
          participants={store.participants}
          inferenceHealth={store.inferenceHealth}
          checkingHealth={store.checkingHealth}
          onRefreshHealth={store.refreshInferenceHealth}
        />
      )}

      <main className="flex-1">
        {currentPage === 'landing' && (
          <LandingPage
            onNavigate={navigate}
            onOpenSign={(signLabel) => navigate('reference', { signQuery: signLabel })}
          />
        )}

        {currentPage === 'patient' && (
          <PatientDashboard
            roomId={store.roomId}
            roomMessages={store.roomMessages}
            inferenceHealth={store.inferenceHealth}
            checkingHealth={store.checkingHealth}
            onRefreshHealth={store.refreshInferenceHealth}
            onNavigate={navigate}
            onSendMessage={store.sendMessage}
            onClearRoom={store.clearRoomMessages}
            a11y={store.a11y}
            patientLanguage={store.patientLanguage}
            onPatientLanguageChange={store.setPatientLanguage}
            doctorLanguage={store.doctorLanguage}
            onDoctorLanguageChange={store.setDoctorLanguage}
          />
        )}

        {currentPage === 'recognize' && (
          <LiveRecognitionPage
            roomId={store.roomId}
            inferenceHealth={store.inferenceHealth}
            checkingHealth={store.checkingHealth}
            onRefreshHealth={store.refreshInferenceHealth}
            onNavigate={navigate}
            onSendMessage={store.sendMessage}
            roomMessages={store.roomMessages}
            onClearHistory={store.clearRoomMessages}
            a11y={store.a11y}
            patientLanguage={store.patientLanguage}
            onPatientLanguageChange={store.setPatientLanguage}
            doctorLanguage={store.doctorLanguage}
            onDoctorLanguageChange={store.setDoctorLanguage}
          />
        )}

        {currentPage === 'doctor' && (
          <DoctorDashboard
            roomId={store.roomId}
            roomMessages={store.roomMessages}
            inferenceHealth={store.inferenceHealth}
            onNavigate={navigate}
            onSendMessage={store.sendMessage}
            onClearRoom={store.clearRoomMessages}
            a11y={store.a11y}
            doctorLanguage={store.doctorLanguage}
            onDoctorLanguageChange={store.setDoctorLanguage}
            patientLanguage={store.patientLanguage}
            onPatientLanguageChange={store.setPatientLanguage}
          />
        )}

        {currentPage === 'speech' && (
          <SpeechToTextPage
            roomId={store.roomId}
            roomMessages={store.roomMessages}
            onSendMessage={store.sendMessage}
            onClearHistory={store.clearRoomMessages}
            a11y={store.a11y}
            doctorLanguage={store.doctorLanguage}
            onDoctorLanguageChange={store.setDoctorLanguage}
            patientLanguage={store.patientLanguage}
            onPatientLanguageChange={store.setPatientLanguage}
          />
        )}

        {currentPage === 'assistant' && (
          <HealthcareAssistantPage
            language={store.patientLanguage}
            onLanguageChange={store.setPatientLanguage}
            a11y={store.a11y}
          />
        )}

        {currentPage === 'reference' && (
          <MedicalReferencePage
            a11y={store.a11y}
            initialQuery={referenceFilter}
            onOpenCamera={() => navigate('recognize')}
          />
        )}

        {currentPage === 'history' && (
          <HistoryPage
            messages={store.messages}
            onClearAll={store.clearAllHistory}
            a11y={store.a11y}
          />
        )}

        {currentPage === 'about' && (
          <AboutPage
            inferenceHealth={store.inferenceHealth}
            checkingHealth={store.checkingHealth}
            onRefreshHealth={store.refreshInferenceHealth}
            onNavigate={navigate}
          />
        )}

        {currentPage === 'help' && (
          <HelpAccessibilityPage a11y={store.a11y} onUpdateA11y={store.updateA11y} />
        )}
      </main>

      <Footer onNavigate={navigate} />
    </div>
  );
}
