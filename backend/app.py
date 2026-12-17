import base64
from collections import deque
import json
import logging
import os
import queue
import threading
import traceback
import uuid

import cv2
import ffmpeg
import groq
import mediapipe as mp
import numpy as np
import torch
from flask import Flask, Response, jsonify, request
from flask_cors import CORS
from flask_socketio import SocketIO, emit, join_room

from groq_config import create_groq_client, format_groq_error, get_groq_model
from model import DEFAULT_CLASSES, FEATURE_DIM, TARGET_FRAMES, SignRecognizer

# --- 1. SETUP ---

app = Flask(__name__)
log = logging.getLogger("werkzeug")
log.setLevel(logging.ERROR)

allowed_origins = os.environ.get("CORS_ORIGINS", "*")
origins_list = "*" if allowed_origins == "*" else [o.strip() for o in allowed_origins.split(",") if o.strip()]

CORS(
    app,
    resources={
        r"/*": {
            "origins": origins_list,
            "methods": ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
            "allow_headers": ["Content-Type", "Authorization", "X-Admin-Key"],
        }
    },
)
socketio = SocketIO(
    app,
    cors_allowed_origins=origins_list,
    async_mode="threading",
    ping_timeout=60,
    ping_interval=25,
)

rag_available = False
translation_available = False
try:
    from rag.routes import rag_bp

    app.register_blueprint(rag_bp)
    rag_available = True
except Exception as exc:
    print(f"Optional RAG Healthcare Assistant blueprint unavailable: {exc}")

try:
    from translation.routes import translation_bp

    app.register_blueprint(translation_bp)
    translation_available = True
except Exception as exc:
    print(f"Optional Multilingual Translation blueprint unavailable: {exc}")

WEIGHTS_PATH = os.environ.get("WEIGHTS_PATH", os.path.join(os.path.dirname(__file__), "sign_recognizer_best.pth"))
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
TEMP_FOLDER = os.environ.get("TEMP_FOLDER", os.path.join(os.path.dirname(__file__), "temp_processing"))
os.makedirs(TEMP_FOLDER, exist_ok=True)

# Sliding window & temporal stabilization settings (from Pytorch_Training_Code.ipynb Cell 23)
SMOOTH_WINDOW = int(os.environ.get("SMOOTH_WINDOW", "10"))
CONF_THRESHOLD = float(os.environ.get("CONF_THRESHOLD", "0.60"))

mp_solutions = getattr(mp, "solutions", None)
mp_holistic = getattr(mp_solutions, "holistic", None) if mp_solutions is not None else None
mediapipe_ready = mp_holistic is not None
if not mediapipe_ready:
    print(f"CRITICAL: mediapipe=={getattr(mp, '__version__', 'unknown')} does not expose mp.solutions.holistic. Pin mediapipe==0.10.21.")

groq_client, groq_init_error = create_groq_client()
if groq_client:
    print(f"Groq client initialized successfully (model={get_groq_model()}).")
else:
    print(f"{groq_init_error} /generate_sentence will be unavailable until configured.")

job_queues = {}
session_buffers = {}
session_lock = threading.Lock()
holistic_lock = threading.Lock()
live_holistic = None


def get_live_holistic():
    global live_holistic
    if not mediapipe_ready:
        raise RuntimeError("MediaPipe solutions.holistic is unavailable. Install mediapipe==0.10.21.")
    if live_holistic is None:
        live_holistic = mp_holistic.Holistic(min_detection_confidence=0.5, min_tracking_confidence=0.5)
    return live_holistic


# --- 2. MEDIAPIPE KEYPOINT EXTRACTION & PREPROCESSING ---

def extract_keypoints(res) -> np.ndarray:
    """
    Exact raw 1662-D MediaPipe Holistic keypoint extraction from app.py & notebook Cell 5/12/23:
    pose(33*4) + face(468*3) + left_hand(21*3) + right_hand(21*3) = 1662 float32
    """
    pose = (
        np.array([[l.x, l.y, l.z, l.visibility] for l in res.pose_landmarks.landmark]).flatten()
        if res.pose_landmarks
        else np.zeros(33 * 4)
    )
    face = (
        np.array([[l.x, l.y, l.z] for l in res.face_landmarks.landmark]).flatten()
        if res.face_landmarks
        else np.zeros(468 * 3)
    )
    lh = (
        np.array([[l.x, l.y, l.z] for l in res.left_hand_landmarks.landmark]).flatten()
        if res.left_hand_landmarks
        else np.zeros(21 * 3)
    )
    rh = (
        np.array([[l.x, l.y, l.z] for l in res.right_hand_landmarks.landmark]).flatten()
        if res.right_hand_landmarks
        else np.zeros(21 * 3)
    )
    return np.concatenate([pose, face, lh, rh]).astype(np.float32)


def normalize_sequence_length(all_keypoints: list, target_frames: int = TARGET_FRAMES) -> np.ndarray:
    """
    Uniformly samples or zero-pads keypoint frames to exact (60, 1662) tensor input,
    matching app.py lines 116-123.
    """
    if len(all_keypoints) > target_frames:
        indices = np.linspace(0, len(all_keypoints) - 1, target_frames, dtype=int)
        final_keypoints_list = [all_keypoints[i] for i in indices]
        return np.array(final_keypoints_list, dtype=np.float32)

    final_keypoints_list = list(all_keypoints)
    if len(final_keypoints_list) < target_frames:
        padding = np.zeros((target_frames - len(final_keypoints_list), FEATURE_DIM), dtype=np.float32)
        if len(final_keypoints_list) == 0:
            return padding
        return np.vstack([np.array(final_keypoints_list, dtype=np.float32), padding])
    return np.array(final_keypoints_list, dtype=np.float32)


# --- 3. CHECKPOINT LOADING ---

model = None
classes = []
model_load_error = None

print(f"Loading model checkpoint from {WEIGHTS_PATH}...")
if os.path.exists(WEIGHTS_PATH):
    try:
        ckpt = torch.load(WEIGHTS_PATH, map_location=DEVICE, weights_only=False)
        if isinstance(ckpt, dict) and "state_dict" in ckpt:
            classes = list(ckpt.get("classes") or DEFAULT_CLASSES)
            state_dict = ckpt["state_dict"]
        else:
            classes = list(DEFAULT_CLASSES)
            state_dict = ckpt
        model = SignRecognizer(FEATURE_DIM, len(classes)).to(DEVICE)
        model.load_state_dict(state_dict)
        model.eval()
        print(f"Model loaded successfully: {len(classes)} classes on {str(DEVICE).upper()} device.")
    except Exception as e:
        model_load_error = f"Failed to load checkpoint '{WEIGHTS_PATH}': {e}"
        print(f"Critical error loading model: {model_load_error}")
        model, classes = None, []
else:
    model_load_error = f"Checkpoint file not found at '{WEIGHTS_PATH}'. Place sign_recognizer_best.pth in backend/ or set WEIGHTS_PATH."
    print(f"Warning: {model_load_error}")


def get_session_state(session_id: str) -> dict:
    with session_lock:
        if session_id not in session_buffers:
            session_buffers[session_id] = {
                "keypoints": deque(maxlen=TARGET_FRAMES),
                "preds": deque(maxlen=SMOOTH_WINDOW),
                "confs": deque(maxlen=SMOOTH_WINDOW),
                "last_stable": "NA",
            }
        return session_buffers[session_id]


def run_inference_on_sequence(seq_array: np.ndarray, session_id: str | None = None) -> dict:
    if model is None:
        raise RuntimeError(model_load_error or "Pretrained PyTorch model is not loaded.")

    seq_tensor = torch.from_numpy(seq_array.astype(np.float32)).unsqueeze(0).to(DEVICE)
    with torch.no_grad():
        logits = model(seq_tensor)
        probs = torch.softmax(logits, dim=1)[0].cpu().numpy()

    best_idx = int(probs.argmax())
    prediction = classes[best_idx]
    confidence = float(probs[best_idx])

    top_indices = np.argsort(probs)[::-1][:3]
    top_3 = [
        {"label": classes[int(idx)], "confidence": float(probs[int(idx)])}
        for idx in top_indices
    ]

    stabilized_prediction = prediction if confidence >= CONF_THRESHOLD else "NA"
    is_stabilized = confidence >= CONF_THRESHOLD

    if session_id:
        state = get_session_state(session_id)
        state["preds"].append(best_idx)
        state["confs"].append(confidence)
        if len(state["preds"]) >= min(5, SMOOTH_WINDOW):
            recent_preds = list(state["preds"])[-min(5, SMOOTH_WINDOW):]
            recent_confs = list(state["confs"])[-min(5, SMOOTH_WINDOW):]
            if len(set(recent_preds)) == 1 and all(c >= CONF_THRESHOLD for c in recent_confs):
                stabilized_prediction = classes[best_idx]
                is_stabilized = True
                state["last_stable"] = stabilized_prediction
            else:
                stabilized_prediction = "NA"
                is_stabilized = False

    return {
        "prediction": prediction,
        "confidence": confidence,
        "stabilized_prediction": stabilized_prediction,
        "is_stabilized": is_stabilized,
        "top_3": top_3,
        "sequence_frames": int(seq_array.shape[0]),
    }


# --- 4. BACKGROUND VIDEO SEGMENT PROCESSING (REUSED FROM app.py) ---

def process_video_in_background(main_video_path: str, segments: list, job_id: str):
    q = job_queues.get(job_id)
    if not q:
        return

    try:
        if model is None:
            q.put({"error": model_load_error or "Model checkpoint not loaded."})
            return

        with mp_holistic.Holistic(min_detection_confidence=0.5, min_tracking_confidence=0.5) as holistic:
            for segment in segments:
                segment_id = segment["id"]
                start_time = segment["start"]
                end_time = segment["end"]
                clip_path = os.path.join(TEMP_FOLDER, f"job_{job_id}_segment_{segment_id}.webm")

                try:
                    (
                        ffmpeg.input(main_video_path, ss=start_time, to=end_time)
                        .output(clip_path, loglevel="quiet", **{"c:v": "libvpx-vp9", "an": None})
                        .run(overwrite_output=True, capture_stdout=True, capture_stderr=True)
                    )

                    all_keypoints = []
                    cap = cv2.VideoCapture(clip_path)
                    while True:
                        ok, frame = cap.read()
                        if not ok:
                            break
                        results = holistic.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
                        all_keypoints.append(extract_keypoints(results))
                    cap.release()

                    if not all_keypoints:
                        raise RuntimeError("Could not extract any keypoints from the segment clip.")

                    final_keypoints = normalize_sequence_length(all_keypoints, TARGET_FRAMES)
                    res = run_inference_on_sequence(final_keypoints)
                    q.put({
                        "segmentId": segment_id,
                        "prediction": res["prediction"],
                        "confidence": res["confidence"],
                        "top_3": res["top_3"],
                    })
                except Exception as e:
                    traceback.print_exc()
                    q.put({"error": str(e), "segmentId": segment_id})
                finally:
                    if os.path.exists(clip_path):
                        os.remove(clip_path)
    finally:
        q.put(None)
        if os.path.exists(main_video_path):
            os.remove(main_video_path)


# --- 5. API ENDPOINTS ---

@app.route("/", methods=["GET"])
def root_status():
    return jsonify({
        "service": "SignCare AI PyTorch Inference Backend",
        "status": "ok" if (model is not None and mediapipe_ready) else "degraded",
        "model_loaded": model is not None,
        "mediapipe_solutions_ready": mediapipe_ready,
        "health_endpoint": "/health",
    }), 200 if (model is not None and mediapipe_ready) else 503


@app.route("/health", methods=["GET"])
def health_check():
    healthy = (model is not None) and mediapipe_ready
    error_msg = model_load_error
    if not mediapipe_ready:
        mp_err = f"MediaPipe {getattr(mp, '__version__', 'unknown')} missing mp.solutions.holistic (requires mediapipe==0.10.21)."
        error_msg = f"{error_msg}; {mp_err}" if error_msg else mp_err

    status_label = "ok" if healthy else ("mediapipe_error" if not mediapipe_ready else "model_missing")
    return jsonify({
        "status": status_label,
        "model_loaded": model is not None,
        "mediapipe_solutions_ready": mediapipe_ready,
        "mediapipe_version": getattr(mp, "__version__", "unknown"),
        "torch_version": torch.__version__,
        "weights_path": WEIGHTS_PATH,
        "weights_exists": os.path.exists(WEIGHTS_PATH),
        "error": error_msg,
        "device": str(DEVICE),
        "architecture": "SignRecognizer (Bi-LSTM + Soft-Attention)",
        "seq_len": TARGET_FRAMES,
        "feature_dim": FEATURE_DIM,
        "num_classes": len(classes) if classes else len(DEFAULT_CLASSES),
        "classes": classes if classes else DEFAULT_CLASSES,
        "groq_configured": groq_client is not None,
        "groq_model": get_groq_model(),
        "rag_available": rag_available,
        "translation_available": translation_available,
    }), 200 if healthy else 503


@app.route("/predict_landmarks", methods=["POST"])
def predict_landmarks():
    if model is None:
        return jsonify({
            "error": model_load_error or "Model checkpoint not loaded.",
            "model_loaded": False,
        }), 503

    try:
        data = request.get_json(force=True)
        sequence = data.get("sequence")
        session_id = data.get("session_id")
        if not isinstance(sequence, list) or len(sequence) == 0:
            return jsonify({"error": "Provide non-empty 'sequence' array of 1662-D landmark frames."}), 400

        arr = np.array(sequence, dtype=np.float32)
        if arr.ndim != 2 or arr.shape[1] != FEATURE_DIM:
            return jsonify({
                "error": f"Expected shape (N, {FEATURE_DIM}), got {arr.shape}."
            }), 400

        seq_60 = normalize_sequence_length(list(arr), TARGET_FRAMES)
        result = run_inference_on_sequence(seq_60, session_id=session_id)
        return jsonify(result), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@app.route("/predict_frame", methods=["POST"])
def predict_frame():
    if model is None:
        return jsonify({
            "error": model_load_error or "Model checkpoint not loaded.",
            "model_loaded": False,
        }), 503

    try:
        data = request.get_json(force=True)
        image_b64 = data.get("image")
        session_id = data.get("session_id", "default")
        if not image_b64:
            return jsonify({"error": "Missing base64 'image' field."}), 400

        if "," in image_b64:
            image_b64 = image_b64.split(",", 1)[1]
        img_bytes = base64.b64decode(image_b64)
        np_arr = np.frombuffer(img_bytes, np.uint8)
        frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        if frame is None:
            return jsonify({"error": "Could not decode image frame."}), 400

        with holistic_lock:
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            results = get_live_holistic().process(rgb)
            keypoints = extract_keypoints(results)

        state = get_session_state(session_id)
        state["keypoints"].append(keypoints)
        buffered = len(state["keypoints"])

        if buffered < 15:
            return jsonify({
                "status": "buffering",
                "buffered_frames": buffered,
                "target_frames": TARGET_FRAMES,
                "hands_detected": bool(results.left_hand_landmarks or results.right_hand_landmarks),
            }), 200

        seq_60 = normalize_sequence_length(list(state["keypoints"]), TARGET_FRAMES)
        res = run_inference_on_sequence(seq_60, session_id=session_id)
        res["buffered_frames"] = buffered
        res["target_frames"] = TARGET_FRAMES
        res["hands_detected"] = bool(results.left_hand_landmarks or results.right_hand_landmarks)
        return jsonify(res), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@app.route("/reset_session", methods=["POST"])
def reset_session():
    data = request.get_json(silent=True) or {}
    session_id = data.get("session_id", "default")
    with session_lock:
        session_buffers.pop(session_id, None)
    return jsonify({"status": "reset", "session_id": session_id}), 200


@app.route("/predict_video", methods=["POST"])
def predict_video():
    if model is None:
        return jsonify({
            "error": model_load_error or "Model checkpoint not loaded.",
            "model_loaded": False,
        }), 503

    if "video" not in request.files:
        return jsonify({"error": "No video file provided."}), 400

    video_file = request.files["video"]
    ext = os.path.splitext(video_file.filename or "clip.webm")[1] or ".webm"
    video_path = os.path.join(TEMP_FOLDER, f"{uuid.uuid4()}{ext}")
    video_file.save(video_path)

    try:
        all_keypoints = []
        cap = cv2.VideoCapture(video_path)
        with mp_holistic.Holistic(min_detection_confidence=0.5, min_tracking_confidence=0.5) as holistic:
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                results = holistic.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
                all_keypoints.append(extract_keypoints(results))
        cap.release()

        if not all_keypoints:
            return jsonify({"error": "Could not extract any frames from uploaded video."}), 400

        seq_60 = normalize_sequence_length(all_keypoints, TARGET_FRAMES)
        res = run_inference_on_sequence(seq_60)
        res["total_video_frames"] = len(all_keypoints)
        return jsonify(res), 200
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
    finally:
        if os.path.exists(video_path):
            os.remove(video_path)


@app.route("/classify", methods=["POST"])
def handle_classification_request():
    if model is None:
        return jsonify({"error": model_load_error or "Model checkpoint not loaded."}), 503
    if "video" not in request.files:
        return jsonify({"error": "No video file provided"}), 400
    if "segments" not in request.form:
        return jsonify({"error": "No segments data provided"}), 400

    video_file = request.files["video"]
    segments = json.loads(request.form["segments"])

    filename = f"{uuid.uuid4()}.webm"
    main_video_path = os.path.join(TEMP_FOLDER, filename)
    video_file.save(main_video_path)

    job_id = str(uuid.uuid4())
    job_queues[job_id] = queue.Queue()

    thread = threading.Thread(target=process_video_in_background, args=(main_video_path, segments, job_id))
    thread.start()

    return jsonify({"job_id": job_id}), 202


@app.route("/stream/<job_id>")
def stream_results(job_id: str):
    q = job_queues.get(job_id)
    if not q:
        return jsonify({"error": "Invalid or expired job ID"}), 404

    def generate():
        while True:
            result = q.get()
            if result is None:
                yield "event: complete\ndata: {}\n\n"
                break
            yield f"data: {json.dumps(result)}\n\n"
        if job_id in job_queues:
            del job_queues[job_id]

    return Response(generate(), mimetype="text/event-stream")


@app.route("/generate_sentence", methods=["POST"])
def generate_sentence_endpoint():
    active_client = groq_client
    init_err = groq_init_error
    if active_client is None:
        active_client, init_err = create_groq_client()
    if not active_client:
        return jsonify({
            "error": init_err or "Groq client is not initialized. Set GROQ_API_KEY on the backend."
        }), 503

    try:
        data = request.get_json()
        glosses = data.get("glosses", [])
        context_sentences = data.get("context_sentences", [])
        if not isinstance(glosses, list) or not isinstance(context_sentences, list):
            return jsonify({"error": "Inputs 'glosses' and 'context_sentences' must be lists."}), 400
    except Exception:
        return jsonify({"error": "Invalid JSON format in request body."}), 400

    system_prompt = """
You are a medical communication assistant designed to help deaf and mute individuals communicate their health concerns effectively.
Generate ONE clear, grammatically correct medical English sentence combining the recognized Indian Sign Language (ISL) gesture words and any symptom context.
Available ISL Gesture Words: "Baby", "Bill", "Boy", "Brother", "cold", "Daughter", "Deaf", "Doctor", "dry", "Family", "Father", "Girl", "healthy", "Heavy", "High", "Hospital", "Medicine", "Money", "Mother", "Patient", "sick", "Sister", "Son", "Weak".
Prioritize medical clarity. Output ONLY the final sentence without quotes or markdown.
"""
    user_content = f"Glosses: {json.dumps(glosses)}\nContext: {json.dumps(context_sentences)}"
    model_name = get_groq_model()

    try:
        chat_completion = active_client.chat.completions.create(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ],
            model=model_name,
            temperature=0.4,
            max_tokens=150,
        )
        generated_sentence = (chat_completion.choices[0].message.content or "").strip().strip('"')
        if not generated_sentence:
            return jsonify({"error": "Failed to generate sentence from LLM: empty response from Groq."}), 502
        return jsonify({
            "generated_sentence": generated_sentence,
            "model": model_name,
            "provider": "groq",
        }), 200
    except Exception as e:
        err_msg, status_code = format_groq_error(e, model_name)
        return jsonify({"error": f"Failed to generate sentence from LLM: {err_msg}"}), status_code


# --- 6. SOCKET.IO REAL-TIME INFERENCE ---

@socketio.on("join_inference_session")
def handle_join_inference(data):
    session_id = (data or {}).get("session_id", "default")
    join_room(session_id)
    emit("inference_status", {
        "session_id": session_id,
        "model_loaded": model is not None,
        "error": model_load_error,
    })


@socketio.on("landmark_sequence")
def handle_landmark_sequence(data):
    session_id = (data or {}).get("session_id", "default")
    sequence = (data or {}).get("sequence", [])
    if model is None:
        emit("prediction_error", {"error": model_load_error or "Model not loaded."})
        return
    try:
        arr = np.array(sequence, dtype=np.float32)
        if arr.ndim != 2 or arr.shape[1] != FEATURE_DIM:
            emit("prediction_error", {"error": f"Invalid sequence shape {arr.shape}"})
            return
        seq_60 = normalize_sequence_length(list(arr), TARGET_FRAMES)
        res = run_inference_on_sequence(seq_60, session_id=session_id)
        emit("prediction_result", res)
    except Exception as e:
        emit("prediction_error", {"error": str(e)})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5020"))
    print(f"SignCare AI PyTorch Inference Server listening on http://0.0.0.0:{port}")
    socketio.run(app, host="0.0.0.0", port=port, allow_unsafe_werkzeug=True)
