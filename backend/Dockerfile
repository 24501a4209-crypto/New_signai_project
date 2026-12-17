FROM python:3.10-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=5020 \
    OMP_NUM_THREADS=2 \
    MKL_NUM_THREADS=2 \
    MEDIAPIPE_DISABLE_GPU=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    libsm6 \
    libxext6 \
    libxrender-dev \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

RUN pip install --no-cache-dir --upgrade pip

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY model.py groq_config.py app.py sign_recognizer_best.pth ./
COPY rag ./rag
COPY translation ./translation

# Verify MediaPipe legacy solutions API and PyTorch checkpoint loading at build time
RUN python -c "import torch, cv2, mediapipe as mp; \
    assert hasattr(mp, 'solutions') and hasattr(mp.solutions, 'holistic'), 'mediapipe.solutions.holistic unavailable'; \
    from model import DEFAULT_CLASSES, FEATURE_DIM, SignRecognizer; \
    ckpt = torch.load('sign_recognizer_best.pth', map_location='cpu', weights_only=False); \
    sd = ckpt['state_dict'] if isinstance(ckpt, dict) and 'state_dict' in ckpt else ckpt; \
    cls = list(ckpt.get('classes') or DEFAULT_CLASSES) if isinstance(ckpt, dict) else DEFAULT_CLASSES; \
    m = SignRecognizer(FEATURE_DIM, len(cls)); m.load_state_dict(sd); m.eval(); \
    print('Verified MediaPipe', mp.__version__, 'and SignRecognizer', len(cls), 'classes')"

EXPOSE 5020

HEALTHCHECK --interval=30s --timeout=10s --start-period=25s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${PORT}/health || exit 1

CMD ["sh", "-c", "gunicorn --worker-class gthread --threads 4 -w 1 --timeout 120 --bind 0.0.0.0:${PORT} app:app"]
