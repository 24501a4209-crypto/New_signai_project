# SignCare AI — PyTorch Sign Recognition Backend

This directory contains the production Flask + PyTorch + MediaPipe Holistic inference server for **SignCare AI**, built directly from the uploaded `app.py` and `Pytorch_Training_Code.ipynb`.

## Model Architecture
- **Network**: `SignRecognizer` (`model.py`) — 1-layer Bidirectional LSTM (`in_dim=1662`, `hidden=128`) + Soft-Attention (`256 -> 1`) + `LayerNorm(256)` + MLP (`256 -> 128 -> ReLU -> Dropout(0.4) -> 24`).
- **Input Tensor**: `(batch, 60, 1662)` float32 raw MediaPipe Holistic landmarks (Pose `33×4` + Face `468×3` + Left Hand `21×3` + Right Hand `21×3`).
- **Checkpoint**: `sign_recognizer_best.pth` (`{"state_dict": ..., "classes": [...]}`).

## Setup & Local Run
1. Place your trained checkpoint file `sign_recognizer_best.pth` inside `backend/`.
2. Create a Python 3.10 virtual environment and install dependencies:
   ```bash
   cd backend
   python -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```
3. Start the server:
   ```bash
   python app.py
   ```
4. Verify health:
   ```bash
   curl http://localhost:5020/health
   ```

## Public Deployment (Cloud Run / Railway / Render / Docker)
```bash
cd backend
docker build -t signcare-inference .
docker run -p 5020:5020 -e CORS_ORIGINS="https://your-frontend-domain.com" signcare-inference
```
Then set `INFERENCE_BACKEND_URL=https://your-public-inference-url` (on the Express web server) or `VITE_INFERENCE_API_URL=https://your-public-inference-url` (on the frontend).
