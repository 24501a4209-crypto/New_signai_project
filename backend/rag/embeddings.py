import os
from typing import List
import requests

EMBEDDING_PROVIDER = os.environ.get("RAG_EMBEDDING_PROVIDER", "auto").strip().lower()
GEMINI_EMBEDDING_MODEL = os.environ.get("GEMINI_EMBEDDING_MODEL", "text-embedding-004").strip()

_chroma_default_ef = None


def _get_chroma_default_ef():
    global _chroma_default_ef
    if _chroma_default_ef is None:
        from chromadb.utils.embedding_functions import DefaultEmbeddingFunction

        _chroma_default_ef = DefaultEmbeddingFunction()
    return _chroma_default_ef


def _embed_via_gemini(texts: List[str], task_type: str) -> List[List[float]]:
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if not api_key or api_key == "MY_GEMINI_API_KEY":
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    model_name = GEMINI_EMBEDDING_MODEL
    if not model_name.startswith("models/"):
        model_path = f"models/{model_name}"
    else:
        model_path = model_name

    url = f"https://generativelanguage.googleapis.com/v1beta/{model_path}:batchEmbedContents"
    vectors: List[List[float]] = []

    # Batch up to 50 chunks per request
    for i in range(0, len(texts), 50):
        batch = texts[i : i + 50]
        payload = {
            "requests": [
                {
                    "model": model_path,
                    "content": {"parts": [{"text": text}]},
                    "taskType": task_type,
                }
                for text in batch
            ]
        }
        resp = requests.post(url, params={"key": api_key}, json=payload, timeout=25)
        if resp.status_code != 200:
            raise RuntimeError(f"Gemini embedding API HTTP {resp.status_code}: {resp.text[:300]}")
        data = resp.json()
        embeddings = data.get("embeddings", [])
        if len(embeddings) != len(batch):
            raise RuntimeError("Gemini embedding response count mismatch.")
        for emb in embeddings:
            values = emb.get("values")
            if not values:
                raise RuntimeError("Gemini embedding returned empty vector.")
            vectors.append([float(v) for v in values])

    return vectors


def get_active_embedding_info() -> dict:
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    has_gemini = bool(api_key and api_key != "MY_GEMINI_API_KEY")

    if EMBEDDING_PROVIDER == "gemini" or (EMBEDDING_PROVIDER == "auto" and has_gemini):
        return {
            "provider": "gemini",
            "model": GEMINI_EMBEDDING_MODEL,
        }
    return {
        "provider": "chroma_default_minilm",
        "model": "all-MiniLM-L6-v2 (ONNX)",
    }


def generate_embeddings(texts: List[str], is_query: bool = False) -> tuple[List[List[float]], dict]:
    if not texts:
        return [], get_active_embedding_info()

    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    has_gemini = bool(api_key and api_key != "MY_GEMINI_API_KEY")

    if EMBEDDING_PROVIDER == "gemini":
        task = "RETRIEVAL_QUERY" if is_query else "RETRIEVAL_DOCUMENT"
        return _embed_via_gemini(texts, task), {"provider": "gemini", "model": GEMINI_EMBEDDING_MODEL}

    if EMBEDDING_PROVIDER == "auto" and has_gemini:
        try:
            task = "RETRIEVAL_QUERY" if is_query else "RETRIEVAL_DOCUMENT"
            return _embed_via_gemini(texts, task), {"provider": "gemini", "model": GEMINI_EMBEDDING_MODEL}
        except Exception as exc:
            print(f"Gemini embedding fallback to Chroma DefaultEmbeddingFunction: {exc}")

    ef = _get_chroma_default_ef()
    raw_vecs = ef(texts)
    vectors = [[float(v) for v in vec] for vec in raw_vecs]
    return vectors, {"provider": "chroma_default_minilm", "model": "all-MiniLM-L6-v2 (ONNX)"}
