import os
from typing import Any

DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"


def get_groq_model() -> str:
    """Return the configured Groq chat model ID, defaulting to openai/gpt-oss-20b."""
    configured = (os.environ.get("GROQ_MODEL") or "").strip()
    if not configured or configured == "llama3-8b-8192":
        return DEFAULT_GROQ_MODEL
    return configured


def get_groq_api_key() -> str:
    """Read GROQ_API_KEY strictly from server environment variables."""
    return (os.environ.get("GROQ_API_KEY") or "").strip()


def create_groq_client() -> tuple[Any | None, str | None]:
    """Initialize a Groq client without ever logging or returning the API key."""
    api_key = get_groq_api_key()
    if not api_key:
        return None, "GROQ_API_KEY is not configured on the backend."
    try:
        import groq

        return groq.Groq(api_key=api_key), None
    except Exception as exc:
        return None, _sanitize_error_text(f"Failed to initialize Groq client: {exc}")


def _sanitize_error_text(message: str) -> str:
    api_key = get_groq_api_key()
    cleaned = message
    if api_key:
        cleaned = cleaned.replace(api_key, "[REDACTED]")
    return cleaned


def format_groq_error(exc: Exception, model_name: str | None = None) -> tuple[str, int]:
    """Map Groq API exceptions to safe, actionable error messages and HTTP status codes."""
    raw = _sanitize_error_text(str(exc))
    lower = raw.lower()
    active_model = model_name or get_groq_model()

    if "api_key" in lower or "authentication" in lower or "invalid api key" in lower or "401" in lower:
        return "Groq authentication failed. Verify GROQ_API_KEY on the backend.", 503

    if (
        "decommissioned" in lower
        or "model_decommissioned" in lower
        or "model_not_found" in lower
        or ("model" in lower and ("not found" in lower or "does not exist" in lower or "unavailable" in lower))
    ):
        return (
            f"Groq model '{active_model}' is unavailable or decommissioned. "
            f"Set GROQ_MODEL={DEFAULT_GROQ_MODEL} on the backend.",
            502,
        )

    if "rate_limit" in lower or "429" in lower or "too many requests" in lower:
        return "Groq API rate limit reached. Please wait briefly and try again.", 429

    if "timeout" in lower or "connection" in lower:
        return "Unable to reach Groq API service. Please retry shortly.", 502

    return f"Groq API request failed ({active_model}): {raw}", 502
