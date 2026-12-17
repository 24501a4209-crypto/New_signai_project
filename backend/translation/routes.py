from flask import Blueprint, jsonify, request
from rag.rate_limit import enforce_rate_limit
from translation.translation_service import SUPPORTED_LANGUAGES, translate_text

translation_bp = Blueprint("translation", __name__)


@translation_bp.route("/translate/languages", methods=["GET"])
def get_supported_languages():
    return jsonify({"languages": list(SUPPORTED_LANGUAGES.values())}), 200


@translation_bp.route("/translate", methods=["POST"])
def translate_endpoint():
    limited = enforce_rate_limit("translate", max_requests=60, window_seconds=60)
    if limited:
        return limited

    data = request.get_json(silent=True) or {}
    text = data.get("text", "")
    source_lang = (data.get("source_lang") or "auto").strip().lower()
    target_lang = (data.get("target_lang") or "en").strip().lower()
    medical_context = bool(data.get("medical_context", True))

    if not isinstance(text, str) or not text.strip():
        return jsonify({"error": "Provide a non-empty 'text' string to translate."}), 400
    if len(text) > 4000:
        return jsonify({"error": "Text exceeds maximum length of 4,000 characters."}), 400

    result = translate_text(
        text=text,
        source_lang=source_lang,
        target_lang=target_lang,
        medical_context=medical_context,
    )
    return jsonify(result), 200
