import { InferenceHealth, PredictionResult } from '../types/communication';

const RUNTIME_URL_KEY = 'signcare_inference_url_v1';
const ENV_BACKEND_URL = (import.meta.env.VITE_INFERENCE_API_URL || '').trim().replace(/\/+$/, '');
const DEFAULT_PUBLIC_BACKEND_URL = 'https://signcare-ai-backend.onrender.com';

function isPublicOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';
}

function isLocalUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(url);
}

export function getSavedRuntimeBackendUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (localStorage.getItem(RUNTIME_URL_KEY) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function saveRuntimeBackendUrl(url: string): string {
  const cleaned = url.trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    if (cleaned) {
      localStorage.setItem(RUNTIME_URL_KEY, cleaned);
    } else {
      localStorage.removeItem(RUNTIME_URL_KEY);
    }
  }
  return cleaned;
}

export function getConfiguredInferenceBaseUrl(): string {
  const runtimeOverride = getSavedRuntimeBackendUrl();
  const candidate = runtimeOverride || ENV_BACKEND_URL;
  if (candidate) {
    // Guard: never issue localhost requests from a publicly hosted HTTPS frontend
    if (isPublicOrigin() && isLocalUrl(candidate)) {
      return DEFAULT_PUBLIC_BACKEND_URL;
    }
    return candidate;
  }
  if (isPublicOrigin()) {
    return DEFAULT_PUBLIC_BACKEND_URL;
  }
  return '';
}

export function resolveBackendEndpoint(directPath: string, proxyPath: string): string {
  const base = getConfiguredInferenceBaseUrl();
  return base ? `${base}${directPath}` : proxyPath;
}

function endpoint(directPath: string, proxyPath: string): string {
  return resolveBackendEndpoint(directPath, proxyPath);
}

export async function checkInferenceHealth(): Promise<InferenceHealth> {
  const directBase = getConfiguredInferenceBaseUrl();
  try {
    if (directBase) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch(`${directBase}/health`, { signal: controller.signal });
        if (res.status === 404) {
          const probe = await fetch(`${directBase}/classify`, {
            method: 'GET',
            signal: controller.signal,
          });
          if (probe.status === 405) {
            return {
              reachable: true,
              model_loaded: true,
              legacy_mode: true,
              status: 'legacy_ok',
              architecture: 'SignRecognizer (app.py /classify + SSE)',
              seq_len: 60,
              feature_dim: 1662,
              num_classes: 24,
              backend_url: directBase,
            };
          }
        }
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          return {
            reachable: true,
            model_loaded: false,
            status: 'error',
            backend_url: directBase,
            error: `Inference backend returned HTTP ${res.status} without JSON diagnostics.`,
          };
        }
        const data = await res.json();
        return {
          reachable: true,
          backend_url: directBase,
          ...data,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    if (isPublicOrigin() && ENV_BACKEND_URL && isLocalUrl(ENV_BACKEND_URL)) {
      return {
        reachable: false,
        model_loaded: false,
        status: 'unconfigured',
        error:
          'VITE_INFERENCE_API_URL is set to localhost, which cannot be reached from a public deployment. Set VITE_INFERENCE_API_URL to your deployed HTTPS backend URL.',
      };
    }

    const res = await fetch('/api/health');
    if (!res.ok) {
      return {
        reachable: false,
        model_loaded: false,
        status: 'error',
        error: `Web server health returned HTTP ${res.status}`,
      };
    }
    const data = await res.json();
    return data.inference;
  } catch (err) {
    return {
      reachable: false,
      model_loaded: false,
      status: 'unreachable',
      backend_url: directBase || undefined,
      error: directBase
        ? `PyTorch inference server not reachable at ${directBase} (${err instanceof Error ? err.message : 'fetch failed'})`
        : err instanceof Error
          ? err.message
          : 'Unable to reach server health check',
    };
  }
}

export async function predictLandmarkSequence(
  sequence: number[][],
  sessionId: string
): Promise<PredictionResult> {
  const url = endpoint('/predict_landmarks', '/api/inference/predict-landmarks');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sequence, session_id: sessionId }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Inference failed with status ${res.status}`);
  }
  return data;
}

export async function predictVideoFile(file: File): Promise<PredictionResult> {
  const url = endpoint('/predict_video', '/api/inference/predict-video');
  const formData = new FormData();
  formData.append('video', file);

  const res = await fetch(url, {
    method: 'POST',
    body: formData,
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Video classification failed with status ${res.status}`);
  }
  return data;
}

export interface VideoSegmentInput {
  id: string;
  start: number;
  end: number;
}

/**
 * Connects directly to app.py's /classify + /stream/<job_id> SSE pipeline.
 */
export async function classifyVideoSegments(
  file: File | Blob,
  segments: VideoSegmentInput[]
): Promise<PredictionResult> {
  const classifyUrl = endpoint('/classify', '/api/inference/classify');
  const formData = new FormData();
  formData.append('video', file, file instanceof File ? file.name : 'webcam-clip.webm');
  formData.append('segments', JSON.stringify(segments));

  const res = await fetch(classifyUrl, {
    method: 'POST',
    body: formData,
  });

  const data = await res.json();
  if (!res.ok || !data.job_id) {
    throw new Error(data.error || `Classification job failed (${res.status})`);
  }

  const streamUrl = endpoint(`/stream/${data.job_id}`, `/api/inference/stream/${data.job_id}`);

  return new Promise((resolve, reject) => {
    const es = new EventSource(streamUrl);
    let lastResult: PredictionResult | null = null;

    es.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.error) {
          es.close();
          reject(new Error(payload.error));
          return;
        }
        lastResult = {
          prediction: payload.prediction,
          confidence: payload.confidence,
          stabilized_prediction: payload.prediction,
          is_stabilized: true,
          top_3: payload.top_3 || [{ label: payload.prediction, confidence: payload.confidence }],
        };
      } catch {
        // Ignore malformed event chunk
      }
    };

    es.addEventListener('complete', () => {
      es.close();
      if (lastResult) {
        resolve(lastResult);
      } else {
        reject(new Error('Classification stream completed without prediction results.'));
      }
    });

    es.onerror = () => {
      es.close();
      if (lastResult) {
        resolve(lastResult);
      } else {
        reject(new Error('Lost connection to /stream SSE endpoint.'));
      }
    };
  });
}

export async function resetInferenceSession(sessionId: string): Promise<void> {
  const url = endpoint('/reset_session', '/api/inference/reset-session');
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId }),
    });
  } catch {
    // Ignore reset failure if backend is offline
  }
}

export async function generateClinicalSentence(
  glosses: string[],
  contextSentences: string[]
): Promise<{ generated_sentence: string; provider?: string }> {
  const url = endpoint('/generate_sentence', '/api/inference/generate-sentence');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ glosses, context_sentences: contextSentences }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Sentence generation failed with status ${res.status}`);
  }
  return data;
}
