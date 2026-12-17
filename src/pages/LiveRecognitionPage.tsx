import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  FileVideo,
  Globe,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { ModelStatusNotice } from '../components/ModelStatusNotice';
import { SYMPTOM_CONTEXT_CUES } from '../data/signs';
import {
  classifyVideoSegments,
  generateClinicalSentence,
  predictLandmarkSequence,
  predictVideoFile,
  resetInferenceSession,
} from '../services/inferenceApi';
import { speakText, stopSpeaking } from '../services/speech';
import { getLanguageLabel, LANGUAGE_OPTIONS, translateText } from '../services/translationApi';
import {
  AccessibilitySettings,
  AppPage,
  CommunicationMessage,
  InferenceHealth,
  PredictionResult,
  SupportedLanguage,
} from '../types/communication';
import {
  drawHolisticOverlay,
  extract1662Keypoints,
  HolisticInstance,
  HolisticResults,
  loadMediaPipeHolisticScript,
} from '../utils/mediapipeHolistic';

interface LiveRecognitionPageProps {
  roomId: string;
  inferenceHealth: InferenceHealth;
  checkingHealth: boolean;
  onRefreshHealth: () => void;
  onNavigate: (page: AppPage) => void;
  onSendMessage: (msg: Omit<CommunicationMessage, 'id' | 'roomId' | 'timestamp'>) => void;
  roomMessages: CommunicationMessage[];
  onClearHistory: () => void;
  a11y: AccessibilitySettings;
  patientLanguage: SupportedLanguage;
  onPatientLanguageChange: (lang: SupportedLanguage) => void;
  doctorLanguage: SupportedLanguage;
  onDoctorLanguageChange: (lang: SupportedLanguage) => void;
}

const WINDOW_SIZE = 60;
const INFERENCE_STRIDE = 10;

export const LiveRecognitionPage: React.FC<LiveRecognitionPageProps> = ({
  roomId,
  inferenceHealth,
  checkingHealth,
  onRefreshHealth,
  onNavigate,
  onSendMessage,
  roomMessages,
  onClearHistory,
  a11y,
  patientLanguage,
  onPatientLanguageChange,
  doctorLanguage,
  onDoctorLanguageChange,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const holisticRef = useRef<HolisticInstance | null>(null);
  const rafRef = useRef<number | null>(null);
  const bufferRef = useRef<number[][]>([]);
  const frameCounterRef = useRef<number>(0);
  const inflightRef = useRef<boolean>(false);
  const processingFrameRef = useRef<boolean>(false);
  const sessionIdRef = useRef<string>(`session-${Date.now()}`);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [bufferCount, setBufferCount] = useState(0);
  const [handsDetected, setHandsDetected] = useState(false);
  const [poseDetected, setPoseDetected] = useState(false);
  const [mediapipeReady, setMediapipeReady] = useState(false);

  const [liveResult, setLiveResult] = useState<PredictionResult | null>(null);
  const [inferenceError, setInferenceError] = useState<string | null>(null);
  const [recognizedGlosses, setRecognizedGlosses] = useState<string[]>([]);
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [generatedSentence, setGeneratedSentence] = useState<string>('');
  const [sentenceLoading, setSentenceLoading] = useState(false);
  const [sentenceError, setSentenceError] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [translatedPreview, setTranslatedPreview] = useState<{
    source: string;
    targetLang: SupportedLanguage;
    text: string;
  } | null>(null);
  const [translatingOutput, setTranslatingOutput] = useState(false);
  const [translationNotice, setTranslationNotice] = useState<string | null>(null);

  const [videoUploading, setVideoUploading] = useState(false);
  const [recordingClip, setRecordingClip] = useState(false);
  const [videoResult, setVideoResult] = useState<PredictionResult | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);

  const inferenceHealthRef = useRef(inferenceHealth);
  inferenceHealthRef.current = inferenceHealth;
  const showOverlayRef = useRef(showOverlay);
  showOverlayRef.current = showOverlay;
  const a11yRef = useRef(a11y);
  a11yRef.current = a11y;

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (holisticRef.current) {
      holisticRef.current.close().catch(() => {});
      holisticRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    bufferRef.current = [];
    frameCounterRef.current = 0;
    setBufferCount(0);
    setHandsDetected(false);
    setPoseDetected(false);
    setCameraActive(false);
    setCameraLoading(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      stopSpeaking();
    };
  }, [stopCamera]);

  const handleHolisticResults = useCallback((results: HolisticResults) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (canvas && video && video.videoWidth > 0) {
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        if (showOverlayRef.current) {
          drawHolisticOverlay(ctx, results, canvas.width, canvas.height);
        } else {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      }
    }

    const hasHands = Boolean(
      (results.leftHandLandmarks && results.leftHandLandmarks.length > 0) ||
        (results.rightHandLandmarks && results.rightHandLandmarks.length > 0)
    );
    const hasPose = Boolean(results.poseLandmarks && results.poseLandmarks.length > 0);
    setHandsDetected(hasHands);
    setPoseDetected(hasPose);

    const keypoints = extract1662Keypoints(results);
    bufferRef.current.push(keypoints);
    if (bufferRef.current.length > WINDOW_SIZE) {
      bufferRef.current.shift();
    }
    const len = bufferRef.current.length;
    setBufferCount(len);
    frameCounterRef.current += 1;

    if (
      len === WINDOW_SIZE &&
      frameCounterRef.current % INFERENCE_STRIDE === 0 &&
      inferenceHealthRef.current.model_loaded &&
      !inferenceHealthRef.current.legacy_mode &&
      !inflightRef.current
    ) {
      inflightRef.current = true;
      const sequenceSnapshot = bufferRef.current.slice();
      predictLandmarkSequence(sequenceSnapshot, sessionIdRef.current)
        .then((res) => {
          setInferenceError(null);
          setLiveResult(res);
          if (res.is_stabilized && res.stabilized_prediction !== 'NA') {
            setRecognizedGlosses((prev) => {
              if (prev[prev.length - 1] === res.stabilized_prediction) return prev;
              const next = [...prev, res.stabilized_prediction];
              if (a11yRef.current.autoSpeakPatientSigns) {
                speakText(res.stabilized_prediction, { rate: a11yRef.current.speechRate });
              }
              return next;
            });
          }
        })
        .catch((err) => {
          setInferenceError(err instanceof Error ? err.message : 'Inference request failed');
        })
        .finally(() => {
          inflightRef.current = false;
        });
    }
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setInferenceError(null);
    setCameraLoading(true);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser or requires HTTPS.');
      setCameraLoading(false);
      return;
    }

    try {
      await loadMediaPipeHolisticScript();
      setMediapipeReady(true);

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;

      if (!videoRef.current) {
        throw new Error('Video element failed to mount.');
      }
      videoRef.current.srcObject = stream;
      await videoRef.current.play();

      if (!window.Holistic) {
        throw new Error('MediaPipe Holistic failed to initialize.');
      }

      const holistic = new window.Holistic({
        locateFile: (file: string) => `/mediapipe/holistic/${file}`,
      });
      holistic.setOptions({
        modelComplexity: 1,
        smoothLandmarks: true,
        enableSegmentation: false,
        refineFaceLandmarks: false,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      holistic.onResults(handleHolisticResults);
      holisticRef.current = holistic;

      setCameraActive(true);
      setCameraLoading(false);

      const pumpFrame = async () => {
        if (!streamRef.current || !videoRef.current || !holisticRef.current) return;
        if (videoRef.current.readyState >= 2 && !processingFrameRef.current) {
          processingFrameRef.current = true;
          try {
            await holisticRef.current.send({ image: videoRef.current });
          } catch {
            // Skip dropped frame safely
          } finally {
            processingFrameRef.current = false;
          }
        }
        rafRef.current = requestAnimationFrame(pumpFrame);
      };
      rafRef.current = requestAnimationFrame(pumpFrame);
    } catch (err) {
      stopCamera();
      if (err instanceof DOMException) {
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          setCameraError('Camera permission was denied. Please allow camera access in your browser settings and try again.');
        } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          setCameraError('No webcam device was found on this system.');
        } else if (err.name === 'NotReadableError') {
          setCameraError('Your webcam is currently in use by another application.');
        } else {
          setCameraError(`Camera error: ${err.message}`);
        }
      } else {
        setCameraError(err instanceof Error ? err.message : 'Unable to start camera.');
      }
    }
  }, [handleHolisticResults, stopCamera]);

  const handleClassifyWindowNow = async () => {
    if (bufferRef.current.length === 0) {
      setInferenceError('Start the camera and capture frames before classifying.');
      return;
    }
    setInferenceError(null);
    try {
      const res = await predictLandmarkSequence(bufferRef.current.slice(), sessionIdRef.current);
      setLiveResult(res);
      if (res.prediction) {
        setRecognizedGlosses((prev) =>
          prev[prev.length - 1] === res.prediction ? prev : [...prev, res.prediction]
        );
      }
    } catch (err) {
      setInferenceError(err instanceof Error ? err.message : 'Inference request failed');
    }
  };

  const handleVideoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVideoError(null);
    setVideoResult(null);
    setVideoUploading(true);
    try {
      const res = inferenceHealth.legacy_mode
        ? await classifyVideoSegments(file, [{ id: '1', start: 0, end: 4.0 }])
        : await predictVideoFile(file);
      setVideoResult(res);
      setLiveResult(res);
      if (res.prediction) {
        setRecognizedGlosses((prev) => [...prev, res.prediction]);
        if (a11y.autoSpeakPatientSigns) {
          speakText(res.prediction, { rate: a11y.speechRate });
        }
      }
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Failed to classify uploaded video.');
    } finally {
      setVideoUploading(false);
      e.target.value = '';
    }
  };

  const handleRecordAndClassifyClip = async () => {
    if (!streamRef.current || recordingClip) return;
    if (typeof MediaRecorder === 'undefined') {
      setInferenceError('MediaRecorder is not supported in this browser.');
      return;
    }

    setInferenceError(null);
    setRecordingClip(true);

    try {
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(streamRef.current, { mimeType });
      const chunks: BlobPart[] = [];

      const recordedBlob = await new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onerror = () => reject(new Error('Failed to record webcam clip.'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));

        recorder.start();
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        }, 3000);
      });

      const res = await classifyVideoSegments(recordedBlob, [{ id: '1', start: 0, end: 3.0 }]);
      setLiveResult(res);
      if (res.prediction) {
        setRecognizedGlosses((prev) => [...prev, res.prediction]);
        if (a11y.autoSpeakPatientSigns) {
          speakText(res.prediction, { rate: a11y.speechRate });
        }
      }
    } catch (err) {
      setInferenceError(err instanceof Error ? err.message : 'Clip classification failed.');
    } finally {
      setRecordingClip(false);
    }
  };

  const toggleSymptom = (symptomId: string) => {
    setSelectedSymptoms((prev) =>
      prev.includes(symptomId) ? prev.filter((s) => s !== symptomId) : [...prev, symptomId]
    );
  };

  const handleGenerateSentence = async () => {
    if (recognizedGlosses.length === 0 && selectedSymptoms.length === 0) {
      setSentenceError('Capture recognized signs or select symptom cues first.');
      return;
    }
    setSentenceError(null);
    setSentenceLoading(true);
    try {
      const res = await generateClinicalSentence(recognizedGlosses, selectedSymptoms);
      setGeneratedSentence(res.generated_sentence);
      if (a11y.autoSpeakPatientSigns) {
        speakText(res.generated_sentence, {
          rate: a11y.speechRate,
          onStart: () => setIsSpeaking(true),
          onEnd: () => setIsSpeaking(false),
        });
      }
    } catch (err) {
      setSentenceError(err instanceof Error ? err.message : 'Could not generate sentence.');
    } finally {
      setSentenceLoading(false);
    }
  };

  const handleSpeakText = async (textToSpeak: string, explicitLang?: SupportedLanguage) => {
    if (!textToSpeak.trim()) return;
    const targetLang = explicitLang || patientLanguage;
    if (targetLang === 'en') {
      speakText(textToSpeak, {
        rate: a11y.speechRate,
        lang: 'en',
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
      return;
    }

    setTranslatingOutput(true);
    setTranslationNotice(null);
    const res = await translateText({
      text: textToSpeak,
      sourceLang: 'en',
      targetLang,
    });
    setTranslatingOutput(false);

    if (res.translated) {
      setTranslatedPreview({
        source: textToSpeak,
        targetLang,
        text: res.translated_text,
      });
      speakText(res.translated_text, {
        rate: a11y.speechRate,
        lang: targetLang,
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    } else {
      setTranslationNotice(res.error || 'Translation unavailable; speaking original English.');
      speakText(textToSpeak, {
        rate: a11y.speechRate,
        lang: 'en',
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    }
  };

  const handleTranslatePreview = async (textToTranslate: string) => {
    if (!textToTranslate.trim()) return;
    const target = doctorLanguage !== 'en' ? doctorLanguage : patientLanguage;
    if (target === 'en') {
      setTranslatedPreview(null);
      setTranslationNotice('Select Telugu or Hindi in Patient or Doctor language to preview a translation.');
      return;
    }
    setTranslatingOutput(true);
    setTranslationNotice(null);
    const res = await translateText({
      text: textToTranslate,
      sourceLang: 'en',
      targetLang: target,
    });
    setTranslatingOutput(false);
    if (res.translated) {
      setTranslatedPreview({ source: textToTranslate, targetLang: target, text: res.translated_text });
    } else {
      setTranslationNotice(res.error || 'Translation failed; original English text preserved.');
    }
  };

  const handleSendToDoctor = async (textToSend: string, kind: 'sign' | 'sentence') => {
    const cleaned = textToSend.trim();
    if (!cleaned) return;
    setTranslationNotice(null);

    let translatedText: string | undefined;
    let translatedLanguage: SupportedLanguage | undefined;
    let translationProvider: string | undefined;
    let translationError: string | undefined;

    if (doctorLanguage !== 'en') {
      setTranslatingOutput(true);
      const res = await translateText({
        text: cleaned,
        sourceLang: 'en',
        targetLang: doctorLanguage,
      });
      setTranslatingOutput(false);
      if (res.translated) {
        translatedText = res.translated_text;
        translatedLanguage = doctorLanguage;
        translationProvider = res.provider;
        setTranslatedPreview({
          source: cleaned,
          targetLang: doctorLanguage,
          text: res.translated_text,
        });
      } else {
        translationError = res.error;
        setTranslationNotice(res.error || 'Translation unavailable — sent original English text.');
      }
    }

    onSendMessage({
      senderRole: 'patient',
      senderName: 'Patient',
      kind,
      text: cleaned,
      originalLanguage: 'en',
      translatedText,
      translatedLanguage,
      translationProvider,
      translationError,
      glosses: recognizedGlosses.length > 0 ? recognizedGlosses : undefined,
      confidence: liveResult?.confidence,
    });
  };

  const handleClearCurrent = () => {
    setRecognizedGlosses([]);
    setSelectedSymptoms([]);
    setGeneratedSentence('');
    setTranslatedPreview(null);
    setTranslationNotice(null);
    setLiveResult(null);
    setVideoResult(null);
    setInferenceError(null);
    setSentenceError(null);
    resetInferenceSession(sessionIdRef.current);
  };

  const activeSpeechTarget =
    generatedSentence ||
    (recognizedGlosses.length > 0 ? recognizedGlosses.join(' ') : liveResult?.prediction || '');

  const doctorIncoming = roomMessages.filter((m) => m.senderRole === 'doctor').slice(-3);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Live Sign Language Recognition
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-1">
            Real-time webcam MediaPipe Holistic landmark tracking (1,662 features × 60 frames) connected to <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">sign_recognizer_best.pth</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleClearCurrent}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Reset Buffer</span>
          </button>
        </div>
      </div>

      <ModelStatusNotice
        health={inferenceHealth}
        checking={checkingHealth}
        onRefresh={onRefreshHealth}
        onOpenHelp={onNavigate}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Webcam + MediaPipe Holistic Canvas */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-sm">
                <span className="font-display font-semibold text-slate-900">Patient Camera Feed</span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="font-mono text-xs text-slate-600 tabular-nums">
                  Buffer {bufferCount} / {WINDOW_SIZE} frames
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowOverlay((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  {showOverlay ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>{showOverlay ? 'Hide Landmarks' : 'Show Landmarks'}</span>
                </button>
              </div>
            </div>

            <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover -scale-x-100 ${cameraActive ? 'block' : 'hidden'}`}
              />
              <canvas
                ref={canvasRef}
                className={`absolute inset-0 w-full h-full object-cover -scale-x-100 pointer-events-none ${
                  cameraActive ? 'block' : 'hidden'
                }`}
              />

              {!cameraActive && (
                <div className="text-center p-8 max-w-md">
                  <div className="w-12 h-12 rounded-xl bg-slate-800 text-blue-400 flex items-center justify-center mx-auto mb-3">
                    <Camera className="w-6 h-6" />
                  </div>
                  <p className="font-display text-base font-semibold text-white">
                    {cameraLoading ? 'Initializing Webcam & MediaPipe Holistic...' : 'Camera Ready'}
                  </p>
                  <p className="text-sm text-slate-300 mt-1.5">
                    Click Start Camera to grant webcam permission and track pose, face, and hand landmarks in real time.
                  </p>
                </div>
              )}

              {cameraActive && (
                <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 bg-slate-900/80 backdrop-blur-xs text-white px-3.5 py-2 rounded-xl text-xs">
                  <div className="flex items-center gap-3">
                    <span>MediaPipe: {mediapipeReady ? 'Active' : 'Loading'}</span>
                    <span className="text-slate-500" aria-hidden="true">·</span>
                    <span>Pose: {poseDetected ? 'Tracked' : 'Searching'}</span>
                    <span className="text-slate-500" aria-hidden="true">·</span>
                    <span>Hands: {handsDetected ? 'Detected' : 'Raise hands in frame'}</span>
                  </div>
                  <span className="font-mono tabular-nums text-blue-300">1,662-D</span>
                </div>
              )}
            </div>

            {cameraError && (
              <div className="px-5 py-3 bg-red-50 border-t border-red-200 text-sm text-red-900">
                {cameraError}
              </div>
            )}

            <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                {!cameraActive ? (
                  <button
                    type="button"
                    disabled={cameraLoading}
                    onClick={startCamera}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-xl transition-colors min-h-[44px] cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{cameraLoading ? 'Starting Camera...' : 'Start Camera'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors min-h-[44px] cursor-pointer"
                  >
                    <CameraOff className="w-4 h-4" />
                    <span>Stop Camera</span>
                  </button>
                )}

                {cameraActive && inferenceHealth.model_loaded && !inferenceHealth.legacy_mode && (
                  <button
                    type="button"
                    onClick={handleClassifyWindowNow}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl transition-colors min-h-[44px] cursor-pointer"
                  >
                    <span>Classify Current 60 Frames</span>
                  </button>
                )}

                {cameraActive && inferenceHealth.model_loaded && (
                  <button
                    type="button"
                    disabled={recordingClip}
                    onClick={handleRecordAndClassifyClip}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 disabled:opacity-60 rounded-xl transition-colors min-h-[44px] cursor-pointer"
                  >
                    <Circle className={`w-3.5 h-3.5 ${recordingClip ? 'fill-red-600 text-red-600' : 'text-blue-700'}`} />
                    <span>{recordingClip ? 'Recording 3s Sign...' : 'Record & Classify Clip (3s)'}</span>
                  </button>
                )}
              </div>

              <label className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl transition-colors min-h-[44px] cursor-pointer">
                <Upload className="w-4 h-4 text-blue-700" />
                <span>{videoUploading ? 'Processing Video...' : 'Test Video Clip'}</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  onChange={handleVideoFileUpload}
                  disabled={videoUploading}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {/* Video Upload Result Panel */}
          {(videoResult || videoError) && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FileVideo className="w-4 h-4 text-blue-700" />
                <span>Uploaded Clip Classification</span>
              </div>
              {videoError ? (
                <p className="text-sm text-red-700 mt-2">{videoError}</p>
              ) : videoResult ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-lg font-display font-bold text-blue-700">{videoResult.prediction}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      Confidence {(videoResult.confidence * 100).toFixed(1)}% · Source frames {videoResult.total_video_frames}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSpeakText(videoResult.prediction)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Speak</span>
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Right: Real-Time Recognition Output, Sentence Builder & Room Bridge */}
        <div className="lg:col-span-5 space-y-5">
          {/* Live PyTorch Prediction Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Model Prediction Output
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {liveResult ? `${(liveResult.confidence * 100).toFixed(1)}%` : 'Awaiting inference'}
              </span>
            </div>

            {inferenceError && (
              <p className="mt-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {inferenceError}
              </p>
            )}

            {liveResult ? (
              <div className="mt-4 space-y-4">
                <div>
                  <p className="text-xs text-slate-500">
                    {liveResult.is_stabilized ? 'Stabilized Sign Recognized' : 'Current Window Candidate'}
                  </p>
                  <div className="mt-1 flex items-baseline justify-between gap-3">
                    <p className="font-display text-3xl font-bold text-blue-700">
                      {liveResult.prediction}
                    </p>
                    <span className="text-xs font-medium text-slate-600">
                      {liveResult.is_stabilized ? 'Confirmed' : 'Stabilizing...'}
                    </span>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-xs font-medium text-slate-500">Top 3 Softmax Probabilities</p>
                  {liveResult.top_3.map((cand) => (
                    <div key={cand.label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-800">{cand.label}</span>
                        <span className="font-mono text-slate-600 tabular-nums">
                          {(cand.confidence * 100).toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-600 rounded-full transition-all"
                          style={{ width: `${Math.round(cand.confidence * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-4 py-6 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                <p className="text-sm font-medium text-slate-700">
                  {inferenceHealth.model_loaded
                    ? 'Start camera and sign for 60 frames to classify'
                    : 'No simulated predictions — PyTorch model required'}
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                  {inferenceHealth.model_loaded
                    ? 'MediaPipe extracts 1,662 features per frame into the Bi-LSTM attention model.'
                    : 'Connect backend/app.py with sign_recognizer_best.pth to receive live predictions.'}
                </p>
              </div>
            )}
          </div>

          {/* Gloss Sequence & Clinical Sentence Builder */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Patient Message & Speech
              </h2>
              {recognizedGlosses.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRecognizedGlosses([])}
                  className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Clear glosses
                </button>
              )}
            </div>

            <div>
              <p className="text-xs text-slate-500 mb-2">Recognized Sign Glosses</p>
              {recognizedGlosses.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {recognizedGlosses.map((g, idx) => (
                    <button
                      key={`${g}-${idx}`}
                      type="button"
                      onClick={() =>
                        setRecognizedGlosses((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                      }
                      title="Click to remove this sign gloss"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-sm font-semibold text-blue-900 bg-blue-50 border border-blue-200 hover:bg-red-50 hover:text-red-800 hover:border-red-200 rounded-lg transition-colors cursor-pointer"
                    >
                      <span>{g}</span>
                      <span aria-hidden="true" className="text-xs opacity-60">×</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">No signs accumulated yet.</p>
              )}
            </div>

            <div>
              <p className="text-xs text-slate-500 mb-2">Optional Symptom Context</p>
              <div className="flex flex-wrap gap-1.5">
                {SYMPTOM_CONTEXT_CUES.map((cue) => {
                  const selected = selectedSymptoms.includes(cue.id);
                  return (
                    <button
                      key={cue.id}
                      type="button"
                      onClick={() => toggleSymptom(cue.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {cue.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {generatedSentence && (
              <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200">
                <p className="text-xs font-medium text-blue-800">Generated Clinical Sentence (Original)</p>
                <p className="text-base font-medium text-slate-900 mt-1">{generatedSentence}</p>
              </div>
            )}

            {/* Multilingual Controls */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Globe className="w-3.5 h-3.5 text-blue-700" />
                <span>Multilingual Output & Room Translation</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="live-patient-lang" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Patient Speech / Display
                  </label>
                  <select
                    id="live-patient-lang"
                    value={patientLanguage}
                    onChange={(e) => onPatientLanguageChange(e.target.value as SupportedLanguage)}
                    className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-blue-600"
                  >
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label} ({opt.nativeLabel})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="live-doctor-lang" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Translate for Doctor
                  </label>
                  <select
                    id="live-doctor-lang"
                    value={doctorLanguage}
                    onChange={(e) => onDoctorLanguageChange(e.target.value as SupportedLanguage)}
                    className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-blue-600"
                  >
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label} ({opt.nativeLabel})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {translatedPreview && translatedPreview.source === activeSpeechTarget && (
                <div className="p-2.5 rounded-lg bg-white border border-blue-200">
                  <p className="text-[11px] font-semibold text-blue-800">
                    Translated ({getLanguageLabel(translatedPreview.targetLang)})
                  </p>
                  <p className="text-sm font-medium text-slate-900 mt-0.5">{translatedPreview.text}</p>
                </div>
              )}

              {translationNotice && (
                <p className="text-xs text-amber-800">{translationNotice}</p>
              )}
            </div>

            {sentenceError && <p className="text-xs text-red-700">{sentenceError}</p>}

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                disabled={sentenceLoading}
                onClick={handleGenerateSentence}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer min-h-[40px]"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                <span>{sentenceLoading ? 'Forming...' : 'Form Sentence'}</span>
              </button>

              {(patientLanguage !== 'en' || doctorLanguage !== 'en') && (
                <button
                  type="button"
                  disabled={!activeSpeechTarget || translatingOutput}
                  onClick={() => handleTranslatePreview(activeSpeechTarget)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-800 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer min-h-[40px]"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{translatingOutput ? 'Translating...' : 'Preview Translation'}</span>
                </button>
              )}

              {!isSpeaking ? (
                <button
                  type="button"
                  disabled={!activeSpeechTarget || translatingOutput}
                  onClick={() => handleSpeakText(activeSpeechTarget)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer min-h-[40px]"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Speak ({patientLanguage.toUpperCase()})</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    stopSpeaking();
                    setIsSpeaking(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer min-h-[40px]"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop Audio</span>
                </button>
              )}

              <button
                type="button"
                disabled={!activeSpeechTarget || translatingOutput}
                onClick={() =>
                  handleSendToDoctor(activeSpeechTarget, generatedSentence ? 'sentence' : 'sign')
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-100 hover:bg-emerald-200 disabled:opacity-50 rounded-lg transition-colors cursor-pointer min-h-[40px]"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send to Room {roomId}</span>
              </button>
            </div>
          </div>

          {/* Incoming Doctor Captions Preview */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Doctor Messages in {roomId}
              </h2>
              <button
                type="button"
                onClick={onClearHistory}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Clear room
              </button>
            </div>
            {doctorIncoming.length > 0 ? (
              <div className="space-y-2.5">
                {doctorIncoming.map((m) => (
                  <div key={m.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-medium text-slate-700">{m.senderName}</span>
                      <span className="font-mono tabular-nums">
                        {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-slate-900">{m.text}</p>
                    {m.translatedText && (
                      <p className="text-sm font-semibold text-blue-800">
                        [{getLanguageLabel(m.translatedLanguage)}] {m.translatedText}
                      </p>
                    )}
                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          speakText(m.translatedText || m.text, {
                            rate: a11y.speechRate,
                            lang: m.translatedText
                              ? m.translatedLanguage || 'en'
                              : m.originalLanguage || 'en',
                          })
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                      >
                        <Volume2 className="w-3 h-3" />
                        <span>Listen</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-slate-400" />
                <span>Spoken instructions from the doctor console appear here in real time.</span>
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
