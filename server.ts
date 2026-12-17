import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { Server as SocketIOServer } from 'socket.io';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const RAW_INFERENCE_URL = (process.env.INFERENCE_BACKEND_URL || '').trim().replace(/\/+$/, '');

const DEFAULT_PUBLIC_INFERENCE_URL = 'https://signcare-ai-backend.onrender.com';

function isLocalhostRequest(hostname?: string): boolean {
  if (!hostname) return false;
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

function getEffectiveInferenceUrl(reqHostname?: string): string | null {
  if (RAW_INFERENCE_URL) {
    // Never allow a localhost backend URL when running in production on a public host
    const isPublicHost = Boolean(reqHostname && !isLocalhostRequest(reqHostname));
    if (isPublicHost && /:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(RAW_INFERENCE_URL)) {
      return DEFAULT_PUBLIC_INFERENCE_URL;
    }
    return RAW_INFERENCE_URL;
  }
  // In local dev on localhost, check local Flask port 5020; otherwise use deployed Render backend
  if (process.env.NODE_ENV !== 'production' && isLocalhostRequest(reqHostname)) {
    return 'http://127.0.0.1:5020';
  }
  return DEFAULT_PUBLIC_INFERENCE_URL;
}

interface RoomMessage {
  id: string;
  roomId: string;
  senderRole: 'patient' | 'doctor';
  senderName: string;
  kind: 'sign' | 'sentence' | 'speech' | 'text';
  text: string;
  originalLanguage?: 'en' | 'te' | 'hi';
  translatedText?: string;
  translatedLanguage?: 'en' | 'te' | 'hi';
  translationProvider?: string;
  translationError?: string;
  glosses?: string[];
  confidence?: number;
  timestamp: string;
}

interface RoomParticipant {
  socketId: string;
  role: 'patient' | 'doctor';
  name: string;
}

const roomMessages = new Map<string, RoomMessage[]>();
const roomParticipants = new Map<string, RoomParticipant[]>();

async function probeInferenceHealth(reqHostname?: string) {
  const targetUrl = getEffectiveInferenceUrl(reqHostname);
  if (!targetUrl) {
    return {
      reachable: false,
      model_loaded: false,
      status: 'unconfigured',
      error:
        'No public PyTorch inference backend URL is configured. Deploy backend/ (Flask port 5020) with sign_recognizer_best.pth and set VITE_INFERENCE_API_URL or INFERENCE_BACKEND_URL.',
      backend_url: null,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${targetUrl}/health`, {
      signal: controller.signal,
    });
    if (res.status === 404) {
      // Check if original uploaded app.py (without /health) is running by probing /classify
      const probeClassify = await fetch(`${targetUrl}/classify`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (probeClassify.status === 405) {
        return {
          reachable: true,
          model_loaded: true,
          legacy_mode: true,
          status: 'legacy_ok',
          architecture: 'SignRecognizer (app.py /classify + SSE)',
          seq_len: 60,
          feature_dim: 1662,
          num_classes: 24,
          backend_url: targetUrl,
        };
      }
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = await res.json();
      return {
        reachable: true,
        backend_url: targetUrl,
        ...payload,
      };
    }
    if (!res.ok) {
      return {
        reachable: true,
        model_loaded: false,
        status: 'error',
        error: `Inference backend returned HTTP ${res.status}`,
        backend_url: targetUrl,
      };
    }
    const payload = await res.json();
    return {
      reachable: true,
      backend_url: targetUrl,
      ...payload,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Connection failed';
    return {
      reachable: false,
      model_loaded: false,
      status: 'unreachable',
      error: `PyTorch inference server not reachable at ${targetUrl} (${message})`,
      backend_url: targetUrl,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
  });

  app.use('/api/inference/predict-landmarks', express.json({ limit: '25mb' }));
  app.use('/api/inference/predict-frame', express.json({ limit: '15mb' }));
  app.use('/api/inference/generate-sentence', express.json({ limit: '2mb' }));
  app.use('/api/inference/reset-session', express.json({ limit: '1mb' }));
  app.use('/api/rag/ask', express.json({ limit: '2mb' }));
  app.use('/api/rag/admin', express.json({ limit: '1mb' }));
  app.use('/api/rag/reindex', express.json({ limit: '1mb' }));
  app.use('/api/translate', express.json({ limit: '2mb' }));
  app.use('/api/rooms', express.json({ limit: '1mb' }));

  // Health endpoint checking both Express web tier and Python PyTorch inference tier
  app.get('/api/health', async (req, res) => {
    const inference = await probeInferenceHealth(req.hostname);
    res.json({
      web_server: 'ok',
      port: PORT,
      timestamp: new Date().toISOString(),
      inference,
      gemini_fallback_configured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
    });
  });

  // Proxy real-time 1662-D MediaPipe landmark sequences to Flask PyTorch SignRecognizer
  app.post('/api/inference/predict-landmarks', async (req, res) => {
    const targetUrl = getEffectiveInferenceUrl(req.hostname);
    if (!targetUrl) {
      res.status(503).json({
        error: 'PyTorch inference backend URL is not configured. Set VITE_INFERENCE_API_URL or INFERENCE_BACKEND_URL.',
        model_loaded: false,
      });
      return;
    }
    try {
      const upstream = await fetch(`${targetUrl}/predict_landmarks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body),
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstream connection error';
      res.status(503).json({
        error: `PyTorch inference server offline at ${targetUrl}: ${message}`,
        model_loaded: false,
      });
    }
  });

  // Proxy single base64 webcam frame to Flask MediaPipe + PyTorch server
  app.post('/api/inference/predict-frame', async (req, res) => {
    const targetUrl = getEffectiveInferenceUrl(req.hostname);
    if (!targetUrl) {
      res.status(503).json({
        error: 'PyTorch inference backend URL is not configured. Set VITE_INFERENCE_API_URL or INFERENCE_BACKEND_URL.',
        model_loaded: false,
      });
      return;
    }
    try {
      const upstream = await fetch(`${targetUrl}/predict_frame`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body),
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstream connection error';
      res.status(503).json({
        error: `PyTorch inference server offline at ${targetUrl}: ${message}`,
        model_loaded: false,
      });
    }
  });

  // Proxy session buffer reset to Flask
  app.post('/api/inference/reset-session', async (req, res) => {
    const targetUrl = getEffectiveInferenceUrl(req.hostname);
    if (!targetUrl) {
      res.status(200).json({ status: 'local_only' });
      return;
    }
    try {
      const upstream = await fetch(`${targetUrl}/reset_session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body || {}),
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch {
      res.status(200).json({ status: 'local_only' });
    }
  });

  // Stream multipart video file uploads directly to Flask /predict_video
  app.post('/api/inference/predict-video', async (req, res) => {
    const targetUrl = getEffectiveInferenceUrl(req.hostname);
    if (!targetUrl) {
      res.status(503).json({
        error: 'PyTorch inference backend URL is not configured. Set VITE_INFERENCE_API_URL or INFERENCE_BACKEND_URL.',
        model_loaded: false,
      });
      return;
    }
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const rawBody = Buffer.concat(chunks);
      const upstream = await fetch(`${targetUrl}/predict_video`, {
        method: 'POST',
        headers: {
          'Content-Type': req.headers['content-type'] || 'application/octet-stream',
        },
        body: rawBody,
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstream connection error';
      res.status(503).json({
        error: `PyTorch video inference server offline at ${targetUrl}: ${message}`,
        model_loaded: false,
      });
    }
  });

  // Proxy multipart video + segments JSON to Flask /classify (from app.py)
  app.post('/api/inference/classify', async (req, res) => {
    const targetUrl = getEffectiveInferenceUrl(req.hostname);
    if (!targetUrl) {
      res.status(503).json({
        error: 'PyTorch inference backend URL is not configured. Set VITE_INFERENCE_API_URL or INFERENCE_BACKEND_URL.',
        model_loaded: false,
      });
      return;
    }
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const rawBody = Buffer.concat(chunks);
      const upstream = await fetch(`${targetUrl}/classify`, {
        method: 'POST',
        headers: {
          'Content-Type': req.headers['content-type'] || 'application/octet-stream',
        },
        body: rawBody,
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstream connection error';
      res.status(503).json({
        error: `PyTorch /classify endpoint offline at ${targetUrl}: ${message}`,
        model_loaded: false,
      });
    }
  });

  // Proxy Server-Sent Events (SSE) from Flask /stream/<job_id>
  app.get('/api/inference/stream/:jobId', async (req, res) => {
    const targetUrl = getEffectiveInferenceUrl(req.hostname);
    if (!targetUrl) {
      res.status(503).json({ error: 'PyTorch inference backend URL is not configured.' });
      return;
    }
    try {
      const upstream = await fetch(`${targetUrl}/stream/${encodeURIComponent(req.params.jobId)}`);
      if (!upstream.ok || !upstream.body) {
        const text = await upstream.text();
        res.status(upstream.status).send(text);
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const reader = upstream.body.getReader();
      req.on('close', () => {
        reader.cancel().catch(() => {});
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(Buffer.from(value));
      }
      res.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'SSE stream error';
      res.status(503).json({ error: message });
    }
  });

  // Gloss-to-sentence clinical phrasing: tries Flask Groq endpoint first, then optional GEMINI_API_KEY fallback
  app.post('/api/inference/generate-sentence', async (req, res) => {
    const { glosses = [], context_sentences = [] } = req.body || {};
    if (!Array.isArray(glosses) || !Array.isArray(context_sentences)) {
      res.status(400).json({ error: 'glosses and context_sentences must be arrays.' });
      return;
    }

    const targetUrl = getEffectiveInferenceUrl(req.hostname);
    let upstreamStatus: number | null = null;
    let upstreamError: string | null = null;
    if (targetUrl) {
      try {
        const upstream = await fetch(`${targetUrl}/generate_sentence`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ glosses, context_sentences }),
        });
        const contentType = upstream.headers.get('content-type') || '';
        const payload = contentType.includes('application/json') ? await upstream.json() : null;
        if (upstream.ok && payload) {
          res.json(payload);
          return;
        }
        upstreamStatus = upstream.status;
        if (payload && typeof payload.error === 'string') {
          upstreamError = payload.error;
        }
      } catch {
        // Fall through to Gemini fallback if configured
      }
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey && geminiKey !== 'MY_GEMINI_API_KEY') {
      try {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const prompt = `Convert these recognized Indian Sign Language medical glosses and symptom cues into ONE clear, respectful, grammatically correct sentence for a hospital doctor. Output ONLY the sentence.\nGlosses: ${JSON.stringify(glosses)}\nSymptom cues: ${JSON.stringify(context_sentences)}`;
        const result = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt,
        });
        const sentence = (result.text || '').trim().replace(/^"|"$/g, '');
        if (sentence) {
          res.json({ generated_sentence: sentence, provider: 'gemini' });
          return;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Sentence generation failed';
        res.status(500).json({ error: upstreamError ? `${upstreamError} | Fallback error: ${msg}` : msg });
        return;
      }
    }

    if (upstreamError && upstreamStatus) {
      res.status(upstreamStatus).json({ error: upstreamError });
      return;
    }

    res.status(503).json({
      error: 'No sentence-generation LLM configured (set GROQ_API_KEY on Flask backend or GEMINI_API_KEY on web server).',
    });
  });

  // --- ADDITIVE RAG HEALTHCARE ASSISTANT & TRANSLATION PROXIES ---

  async function forwardJson(
    req: express.Request,
    res: express.Response,
    upstreamPath: string,
    method: 'GET' | 'POST' | 'DELETE'
  ) {
    const targetUrl = getEffectiveInferenceUrl(req.hostname);
    if (!targetUrl) {
      res.status(503).json({ error: 'Backend URL is not configured.' });
      return;
    }
    try {
      const headers: Record<string, string> = {};
      if (method !== 'GET') headers['Content-Type'] = 'application/json';
      const auth = req.headers['authorization'];
      const adminToken = req.headers['x-admin-token'];
      if (typeof auth === 'string') headers['Authorization'] = auth;
      if (typeof adminToken === 'string') headers['X-Admin-Token'] = adminToken;

      const upstream = await fetch(`${targetUrl}${upstreamPath}`, {
        method,
        headers,
        body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(req.body || {}),
      });
      if (upstream.status === 404) {
        res.status(501).json({
          error: `Endpoint ${upstreamPath} is not yet deployed on ${targetUrl}. Push the updated backend/ modules (rag & translation) to Render.`,
        });
        return;
      }
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : `Failed to reach ${targetUrl}${upstreamPath}`,
      });
    }
  }

  app.get('/api/rag/status', (req, res) => forwardJson(req, res, '/rag/status', 'GET'));
  app.get('/api/rag/admin/status', (req, res) => forwardJson(req, res, '/rag/admin/status', 'GET'));
  app.post('/api/rag/admin/setup', (req, res) => forwardJson(req, res, '/rag/admin/setup', 'POST'));
  app.post('/api/rag/admin/login', (req, res) => forwardJson(req, res, '/rag/admin/login', 'POST'));
  app.get('/api/rag/documents', (req, res) => forwardJson(req, res, '/rag/documents', 'GET'));
  app.delete('/api/rag/documents/:docId', (req, res) =>
    forwardJson(req, res, `/rag/documents/${encodeURIComponent(req.params.docId)}`, 'DELETE')
  );
  app.post('/api/rag/reindex', (req, res) => forwardJson(req, res, '/rag/reindex', 'POST'));
  app.post('/api/rag/ask', (req, res) => forwardJson(req, res, '/rag/ask', 'POST'));

  app.post('/api/rag/documents', async (req, res) => {
    const targetUrl = getEffectiveInferenceUrl(req.hostname);
    if (!targetUrl) {
      res.status(503).json({ error: 'Backend URL is not configured.' });
      return;
    }
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const rawBody = Buffer.concat(chunks);
      const headers: Record<string, string> = {
        'Content-Type': req.headers['content-type'] || 'application/octet-stream',
      };
      if (typeof req.headers['authorization'] === 'string') {
        headers['Authorization'] = req.headers['authorization'];
      }
      if (typeof req.headers['x-admin-token'] === 'string') {
        headers['X-Admin-Token'] = req.headers['x-admin-token'];
      }
      const upstream = await fetch(`${targetUrl}/rag/documents`, {
        method: 'POST',
        headers,
        body: rawBody,
      });
      if (upstream.status === 404) {
        res.status(501).json({
          error: `Endpoint /rag/documents is not yet deployed on ${targetUrl}. Push the updated backend/ modules to Render.`,
        });
        return;
      }
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Document upload proxy failed.',
      });
    }
  });

  app.post('/api/translate', (req, res) => forwardJson(req, res, '/translate', 'POST'));

  // REST room history fetch for initial hydration
  app.get('/api/rooms/:roomId/messages', (req, res) => {
    const roomId = req.params.roomId.toUpperCase();
    res.json({ roomId, messages: roomMessages.get(roomId) || [] });
  });

  // Real-time Socket.IO room bridge between Patient and Doctor views
  io.on('connection', (socket) => {
    let currentRoom: string | null = null;

    socket.on('room:join', (payload: { roomId?: string; role?: 'patient' | 'doctor'; name?: string }) => {
      const roomId = (payload?.roomId || 'WARD-101').trim().toUpperCase();
      const role = payload?.role === 'doctor' ? 'doctor' : 'patient';
      const name = (payload?.name || (role === 'doctor' ? 'Attending Clinician' : 'Patient')).trim();

      if (currentRoom) {
        socket.leave(currentRoom);
        const prev = roomParticipants.get(currentRoom) || [];
        roomParticipants.set(
          currentRoom,
          prev.filter((p) => p.socketId !== socket.id)
        );
        io.to(currentRoom).emit('room:presence', {
          roomId: currentRoom,
          participants: roomParticipants.get(currentRoom) || [],
        });
      }

      currentRoom = roomId;
      socket.join(roomId);

      const participants = (roomParticipants.get(roomId) || []).filter((p) => p.socketId !== socket.id);
      participants.push({ socketId: socket.id, role, name });
      roomParticipants.set(roomId, participants);

      socket.emit('room:history', {
        roomId,
        messages: roomMessages.get(roomId) || [],
      });
      io.to(roomId).emit('room:presence', {
        roomId,
        participants,
      });
    });

    socket.on('room:message', (msg: RoomMessage) => {
      const roomId = (msg?.roomId || currentRoom || 'WARD-101').trim().toUpperCase();
      const list = roomMessages.get(roomId) || [];
      if (!list.some((m) => m.id === msg.id)) {
        const stored: RoomMessage = {
          ...msg,
          roomId,
          timestamp: msg.timestamp || new Date().toISOString(),
        };
        list.push(stored);
        if (list.length > 200) {
          list.splice(0, list.length - 200);
        }
        roomMessages.set(roomId, list);
        io.to(roomId).emit('room:message', stored);
      }
    });

    socket.on('room:clear', (payload: { roomId?: string }) => {
      const roomId = (payload?.roomId || currentRoom || 'WARD-101').trim().toUpperCase();
      roomMessages.set(roomId, []);
      io.to(roomId).emit('room:cleared', { roomId });
    });

    socket.on('disconnect', () => {
      if (currentRoom) {
        const participants = (roomParticipants.get(currentRoom) || []).filter(
          (p) => p.socketId !== socket.id
        );
        roomParticipants.set(currentRoom, participants);
        io.to(currentRoom).emit('room:presence', {
          roomId: currentRoom,
          participants,
        });
      }
    });
  });

  // Serve MediaPipe Holistic WASM/TFLite/data assets directly from disk (bypassing Vite's
  // watch:null public-dir cache) with node_modules/@mediapipe/holistic as fallback.
  const mediapipePublicDir = path.resolve(__dirname, 'public', 'mediapipe', 'holistic');
  const mediapipeModuleDir = path.resolve(__dirname, 'node_modules', '@mediapipe', 'holistic');
  const mediapipeStaticOpts = {
    fallthrough: true,
    setHeaders: (res: express.Response, filePath: string) => {
      if (filePath.endsWith('.wasm')) {
        res.setHeader('Content-Type', 'application/wasm');
      } else if (
        filePath.endsWith('.data') ||
        filePath.endsWith('.tflite') ||
        filePath.endsWith('.binarypb')
      ) {
        res.setHeader('Content-Type', 'application/octet-stream');
      }
    },
  };
  app.use('/mediapipe/holistic', express.static(mediapipePublicDir, mediapipeStaticOpts));
  app.use('/mediapipe/holistic', express.static(mediapipeModuleDir, mediapipeStaticOpts));
  app.use('/mediapipe', (_req, res) => {
    res.status(404).json({ error: 'MediaPipe asset not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SignCare AI web server listening on http://0.0.0.0:${PORT}`);
    console.log(
      RAW_INFERENCE_URL
        ? `Configured PyTorch inference backend: ${RAW_INFERENCE_URL}`
        : 'PyTorch inference backend URL not set (waiting for VITE_INFERENCE_API_URL or INFERENCE_BACKEND_URL)'
    );
  });
}

startServer();
