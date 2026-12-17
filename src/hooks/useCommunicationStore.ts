import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { checkInferenceHealth } from '../services/inferenceApi';
import { speakText } from '../services/speech';
import {
  AccessibilitySettings,
  CommunicationMessage,
  InferenceHealth,
  RoomParticipant,
  SupportedLanguage,
} from '../types/communication';

const HISTORY_KEY = 'signcare_history_v1';
const A11Y_KEY = 'signcare_a11y_v1';
const ROOM_KEY = 'signcare_room_v1';
const PATIENT_LANG_KEY = 'signcare_patient_lang_v1';
const DOCTOR_LANG_KEY = 'signcare_doctor_lang_v1';

const DEFAULT_A11Y: AccessibilitySettings = {
  largeText: false,
  highContrast: false,
  autoSpeakPatientSigns: true,
  autoSpeakDoctorSpeech: false,
  speechRate: 0.95,
};

function loadStoredLanguage(key: string): SupportedLanguage {
  try {
    const val = localStorage.getItem(key);
    if (val === 'en' || val === 'te' || val === 'hi') return val;
    return 'en';
  } catch {
    return 'en';
  }
}

function loadStoredMessages(): CommunicationMessage[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadStoredA11y(): AccessibilitySettings {
  try {
    const raw = localStorage.getItem(A11Y_KEY);
    if (!raw) return DEFAULT_A11Y;
    return { ...DEFAULT_A11Y, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_A11Y;
  }
}

export function useCommunicationStore() {
  const [roomId, setRoomIdState] = useState<string>(() => {
    return (localStorage.getItem(ROOM_KEY) || 'WARD-104').toUpperCase();
  });
  const [role, setRole] = useState<'patient' | 'doctor'>('patient');
  const [patientLanguage, setPatientLanguageState] = useState<SupportedLanguage>(() =>
    loadStoredLanguage(PATIENT_LANG_KEY)
  );
  const [doctorLanguage, setDoctorLanguageState] = useState<SupportedLanguage>(() =>
    loadStoredLanguage(DOCTOR_LANG_KEY)
  );
  const [messages, setMessages] = useState<CommunicationMessage[]>(loadStoredMessages);
  const [roomMessages, setRoomMessages] = useState<CommunicationMessage[]>([]);
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [socketConnected, setSocketConnected] = useState(false);
  const [inferenceHealth, setInferenceHealth] = useState<InferenceHealth>({
    reachable: false,
    model_loaded: false,
    status: 'checking',
  });
  const [checkingHealth, setCheckingHealth] = useState(true);
  const [a11y, setA11y] = useState<AccessibilitySettings>(loadStoredA11y);

  const socketRef = useRef<Socket | null>(null);
  const a11yRef = useRef(a11y);
  a11yRef.current = a11y;
  const roleRef = useRef(role);
  roleRef.current = role;
  const patientLanguageRef = useRef(patientLanguage);
  patientLanguageRef.current = patientLanguage;
  const doctorLanguageRef = useRef(doctorLanguage);
  doctorLanguageRef.current = doctorLanguage;

  useEffect(() => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(messages.slice(-300)));
  }, [messages]);

  useEffect(() => {
    localStorage.setItem(A11Y_KEY, JSON.stringify(a11y));
    document.documentElement.dataset.textScale = a11y.largeText ? 'large' : 'default';
    document.documentElement.dataset.highContrast = a11y.highContrast ? 'true' : 'false';
  }, [a11y]);

  const setPatientLanguage = useCallback((next: SupportedLanguage) => {
    try {
      localStorage.setItem(PATIENT_LANG_KEY, next);
    } catch {
      // Ignore storage errors
    }
    setPatientLanguageState(next);
  }, []);

  const setDoctorLanguage = useCallback((next: SupportedLanguage) => {
    try {
      localStorage.setItem(DOCTOR_LANG_KEY, next);
    } catch {
      // Ignore storage errors
    }
    setDoctorLanguageState(next);
  }, []);

  const setRoomId = useCallback((next: string) => {
    const cleaned = next.trim().toUpperCase() || 'WARD-104';
    localStorage.setItem(ROOM_KEY, cleaned);
    setRoomIdState(cleaned);
  }, []);

  const refreshInferenceHealth = useCallback(async () => {
    setCheckingHealth(true);
    const health = await checkInferenceHealth();
    setInferenceHealth(health);
    setCheckingHealth(false);
    return health;
  }, []);

  useEffect(() => {
    refreshInferenceHealth();
    const timer = window.setInterval(refreshInferenceHealth, 15000);
    return () => window.clearInterval(timer);
  }, [refreshInferenceHealth]);

  useEffect(() => {
    const socket = io({
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketConnected(true);
      socket.emit('room:join', {
        roomId,
        role: roleRef.current,
        name: roleRef.current === 'doctor' ? 'Attending Physician' : 'Patient',
      });
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

    socket.on('room:history', (payload: { roomId: string; messages: CommunicationMessage[] }) => {
      setRoomMessages(payload.messages || []);
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const merged = [...prev];
        for (const msg of payload.messages || []) {
          if (!existingIds.has(msg.id)) {
            merged.push(msg);
          }
        }
        return merged.slice(-300);
      });
    });

    socket.on('room:presence', (payload: { participants: RoomParticipant[] }) => {
      setParticipants(payload.participants || []);
    });

    socket.on('room:message', (msg: CommunicationMessage) => {
      setRoomMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg].slice(-300)));

      if (msg.senderRole === 'patient' && a11yRef.current.autoSpeakPatientSigns) {
        const useTranslated =
          Boolean(msg.translatedText) && msg.translatedLanguage === doctorLanguageRef.current;
        speakText(useTranslated ? msg.translatedText! : msg.text, {
          rate: a11yRef.current.speechRate,
          lang: useTranslated ? msg.translatedLanguage : msg.originalLanguage || 'en',
        });
      } else if (msg.senderRole === 'doctor' && a11yRef.current.autoSpeakDoctorSpeech) {
        const useTranslated =
          Boolean(msg.translatedText) && msg.translatedLanguage === patientLanguageRef.current;
        speakText(useTranslated ? msg.translatedText! : msg.text, {
          rate: a11yRef.current.speechRate,
          lang: useTranslated ? msg.translatedLanguage : msg.originalLanguage || 'en',
        });
      }
    });

    socket.on('room:cleared', () => {
      setRoomMessages([]);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [roomId]);

  useEffect(() => {
    if (socketRef.current?.connected) {
      socketRef.current.emit('room:join', {
        roomId,
        role,
        name: role === 'doctor' ? 'Attending Physician' : 'Patient',
      });
    }
  }, [role, roomId]);

  const sendMessage = useCallback(
    (payload: Omit<CommunicationMessage, 'id' | 'roomId' | 'timestamp'>) => {
      const msg: CommunicationMessage = {
        ...payload,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        roomId,
        timestamp: new Date().toISOString(),
      };

      setRoomMessages((prev) => [...prev, msg]);
      setMessages((prev) => [...prev, msg].slice(-300));

      if (socketRef.current?.connected) {
        socketRef.current.emit('room:message', msg);
      }
      return msg;
    },
    [roomId]
  );

  const clearRoomMessages = useCallback(() => {
    setRoomMessages([]);
    if (socketRef.current?.connected) {
      socketRef.current.emit('room:clear', { roomId });
    }
  }, [roomId]);

  const clearAllHistory = useCallback(() => {
    setMessages([]);
    setRoomMessages([]);
    localStorage.removeItem(HISTORY_KEY);
    if (socketRef.current?.connected) {
      socketRef.current.emit('room:clear', { roomId });
    }
  }, [roomId]);

  const updateA11y = useCallback((patch: Partial<AccessibilitySettings>) => {
    setA11y((prev) => ({ ...prev, ...patch }));
  }, []);

  return {
    roomId,
    setRoomId,
    role,
    setRole,
    patientLanguage,
    setPatientLanguage,
    doctorLanguage,
    setDoctorLanguage,
    messages,
    roomMessages,
    participants,
    socketConnected,
    inferenceHealth,
    checkingHealth,
    refreshInferenceHealth,
    sendMessage,
    clearRoomMessages,
    clearAllHistory,
    a11y,
    updateA11y,
  };
}
