# SignCare AI — Public Deployment Guide

## 1. Required Model Checkpoint
Place your trained PyTorch checkpoint file `sign_recognizer_best.pth` inside `backend/`:
```text
backend/sign_recognizer_best.pth
```

## 2. Deploy the Dockerized Python PyTorch Backend (`backend/`)
The uploaded Flask backend (`app.py`) runs on port **5020** (`PORT=5020`). Deploy `backend/Dockerfile` to Google Cloud Run, Render (`backend/render.yaml`), Railway, or any Docker host:
```bash
cd backend
docker build -t signcare-inference .
docker run -p 5020:5020 -e CORS_ORIGINS="*" signcare-inference
```
Verify the public endpoint returns `"model_loaded": true`:
```bash
curl https://<your-public-inference-url>/health
```

## 3. Connect the Public Frontend via `VITE_INFERENCE_API_URL`
Never use `localhost` or `127.0.0.1` for a publicly deployed frontend. Configure:
- `VITE_INFERENCE_API_URL=https://<your-public-inference-url>` (direct browser HTTPS calls to Flask `/health`, `/predict_landmarks`, `/predict_video`, `/generate_sentence`)
- Optional server proxy: `INFERENCE_BACKEND_URL=https://<your-public-inference-url>`

Alternatively, you can paste your deployed `https://<your-public-inference-url>` directly into the **Connect Backend URL** input on the Live Recognition or Patient Dashboard banner to test immediately.

## 4. Build & Start Web App
```bash
npm install
npm run build
npm start
```
