from flask import Blueprint, jsonify, request
from rag.rag_service import get_rag_service
from rag.rate_limit import enforce_rate_limit

rag_bp = Blueprint("rag", __name__, url_prefix="/rag")


def _require_admin():
    svc = get_rag_service()
    auth = request.headers.get("Authorization") or request.headers.get("X-Admin-Token")
    if not svc.verify_bearer_token(auth):
        return jsonify({"error": "Authorized administrator credentials required."}), 403
    return None


@rag_bp.route("/status", methods=["GET"])
def rag_status():
    try:
        return jsonify(get_rag_service().get_status()), 200
    except Exception as exc:
        return jsonify({"status": "error", "error": str(exc)}), 500


@rag_bp.route("/admin/status", methods=["GET"])
def admin_auth_status():
    return jsonify(get_rag_service().get_admin_auth_status()), 200


@rag_bp.route("/admin/setup", methods=["POST"])
def admin_setup():
    limited = enforce_rate_limit("rag_admin_auth", max_requests=10, window_seconds=60)
    if limited:
        return limited
    data = request.get_json(silent=True) or {}
    try:
        token = get_rag_service().setup_first_run_admin(data.get("passcode", ""))
        return jsonify({"token": token, "status": "configured"}), 201
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@rag_bp.route("/admin/login", methods=["POST"])
def admin_login():
    limited = enforce_rate_limit("rag_admin_auth", max_requests=15, window_seconds=60)
    if limited:
        return limited
    data = request.get_json(silent=True) or {}
    try:
        token = get_rag_service().verify_admin_passcode(data.get("passcode", ""))
        return jsonify({"token": token, "status": "authenticated"}), 200
    except PermissionError as exc:
        return jsonify({"error": str(exc)}), 401
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@rag_bp.route("/documents", methods=["GET"])
def list_documents():
    return jsonify({"documents": get_rag_service().list_public_documents()}), 200


@rag_bp.route("/documents", methods=["POST"])
def upload_document():
    limited = enforce_rate_limit("rag_upload", max_requests=20, window_seconds=60)
    if limited:
        return limited

    denied = _require_admin()
    if denied:
        return denied

    if "file" not in request.files:
        return jsonify({"error": "No document file provided under field 'file'."}), 400

    uploaded = request.files["file"]
    category = request.form.get("category", "General Hospital Info")
    raw_bytes = uploaded.read()

    try:
        result = get_rag_service().ingest_document(uploaded.filename or "", raw_bytes, category=category)
        status_code = 200 if result.get("duplicate") else 201
        return jsonify(result), status_code
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 409
    except Exception as exc:
        return jsonify({"error": f"Document ingestion failed: {exc}"}), 500


@rag_bp.route("/documents/<doc_id>", methods=["DELETE"])
def remove_document(doc_id: str):
    denied = _require_admin()
    if denied:
        return denied

    deleted = get_rag_service().delete_document(doc_id)
    if not deleted:
        return jsonify({"error": "Document not found."}), 404
    return jsonify({"deleted": True, "document": deleted}), 200


@rag_bp.route("/reindex", methods=["POST"])
def reindex_documents():
    denied = _require_admin()
    if denied:
        return denied

    try:
        summary = get_rag_service().reindex_all_documents()
        return jsonify({"status": "reindexed", **summary}), 200
    except Exception as exc:
        return jsonify({"error": f"Re-indexing failed: {exc}"}), 500


@rag_bp.route("/ask", methods=["POST"])
def ask_rag():
    limited = enforce_rate_limit("rag_ask", max_requests=30, window_seconds=60)
    if limited:
        return limited

    data = request.get_json(silent=True) or {}
    question = data.get("question", "")
    language = data.get("language", "en")
    history = data.get("history", [])
    if not isinstance(history, list):
        return jsonify({"error": "Field 'history' must be a list."}), 400

    try:
        result = get_rag_service().answer_question(question=question, language=language, history=history)
        return jsonify(result), 200
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 503
    except Exception as exc:
        return jsonify({"error": f"Healthcare assistant request failed: {exc}"}), 500
