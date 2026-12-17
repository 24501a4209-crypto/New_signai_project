export type AppPage =
  | 'landing'
  | 'patient'
  | 'doctor'
  | 'recognize'
  | 'speech'
  | 'assistant'
  | 'reference'
  | 'history'
  | 'about'
  | 'help';

export type SupportedLanguage = 'en' | 'te' | 'hi';

export type SignCategory =
  | 'Clinical Roles & Places'
  | 'Symptoms & Health State'
  | 'Family & People'
  | 'Severity & Billing';

export interface MedicalSignItem {
  index: number;
  label: string;
  category: SignCategory;
  meaning: string;
  gestureGuide: string;
  clinicalExample: string;
}

export interface CommunicationMessage {
  id: string;
  roomId: string;
  senderRole: 'patient' | 'doctor';
  senderName: string;
  kind: 'sign' | 'sentence' | 'speech' | 'text';
  text: string;
  originalLanguage?: SupportedLanguage;
  translatedText?: string;
  translatedLanguage?: SupportedLanguage;
  translationProvider?: string;
  translationError?: string;
  glosses?: string[];
  confidence?: number;
  timestamp: string;
}

export interface RoomParticipant {
  socketId: string;
  role: 'patient' | 'doctor';
  name: string;
}

export interface TopCandidate {
  label: string;
  confidence: number;
}

export interface PredictionResult {
  prediction: string;
  confidence: number;
  stabilized_prediction: string;
  is_stabilized: boolean;
  top_3: TopCandidate[];
  sequence_frames?: number;
  total_video_frames?: number;
}

export interface InferenceHealth {
  reachable: boolean;
  model_loaded: boolean;
  legacy_mode?: boolean;
  status: string;
  backend_url?: string;
  weights_path?: string;
  weights_exists?: boolean;
  error?: string | null;
  device?: string;
  architecture?: string;
  seq_len?: number;
  feature_dim?: number;
  num_classes?: number;
  classes?: string[];
  groq_configured?: boolean;
  rag_available?: boolean;
  translation_available?: boolean;
}

export interface AccessibilitySettings {
  largeText: boolean;
  highContrast: boolean;
  autoSpeakPatientSigns: boolean;
  autoSpeakDoctorSpeech: boolean;
  speechRate: number;
}

export interface RagDocument {
  doc_id: string;
  filename: string;
  category: string;
  file_type: string;
  size_bytes: number;
  page_count: number;
  chunk_count: number;
  sha256: string;
  uploaded_at: string;
  embedding_signature?: string;
}

export interface RagSource {
  doc_id: string;
  filename: string;
  category: string;
  page: number;
  score: number;
  excerpt: string;
}

export interface RagAdminAuthStatus {
  admin_configured: boolean;
  mode: 'env_secret' | 'claimed_passcode' | 'setup_required';
  needs_first_run_setup: boolean;
}

export interface RagStatus {
  status: string;
  document_count: number;
  chunk_count: number;
  storage_mode: string;
  data_dir?: string;
  persistent_external_configured: boolean;
  embedding?: { provider: string; model: string };
  llm?: {
    configured: boolean;
    active_provider: string | null;
    preferred_provider: string;
    gemini_configured: boolean;
    groq_configured: boolean;
  };
  admin_auth?: RagAdminAuthStatus;
  error?: string;
}

export interface RagAskResult {
  answer: string;
  original_answer: string;
  language: SupportedLanguage;
  grounded: boolean;
  sources: RagSource[];
  disclaimer: string;
  llm?: { provider: string; model: string };
  embedding?: { provider: string; model: string };
  translation_warning?: string | null;
}

export interface TranslationResult {
  original_text: string;
  translated_text: string;
  source_lang: string;
  target_lang: string;
  translated: boolean;
  provider?: string;
  error?: string;
}
