import base64
from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
import secrets
import time
import uuid
from typing import Any

from rag.document_processor import (
    chunk_pages,
    compute_sha256,
    extract_pages_from_file,
    sanitize_filename,
    validate_file_bytes,
)
from rag.embeddings import generate_embeddings, get_active_embedding_info
from rag.llm_service import generate_grounded_rag_answer, get_llm_status
from rag.retriever import retrieve_relevant_chunks
from rag.vector_store import PersistentVectorStore
from translation.translation_service import SUPPORTED_LANGUAGES, translate_text

HEALTHCARE_DISCLAIMER = (
    "Hospital information guidance only. Does not diagnose conditions or prescribe medication. "
    "For medical emergencies, contact local emergency services or an attending clinician immediately."
)


class RagHealthcareService:
    def __init__(self):
        self.vector_store = PersistentVectorStore()
        self.admin_creds_path = os.path.join(self.vector_store.data_dir, "admin_credentials.json")
        self._signing_secret = (
            os.environ.get("RAG_SESSION_SECRET")
            or os.environ.get("SECRET_KEY")
            or secrets.token_hex(32)
        ).encode("utf-8")

    # --- ADMIN AUTHENTICATION (SERVER-SIDE PASSCODE / ONE-TIME CLAIM + HMAC BEARER TOKENS) ---

    def _get_env_admin_key(self) -> str:
        return (os.environ.get("RAG_ADMIN_KEY") or "").strip()

    def _load_claimed_hash(self) -> dict[str, str] | None:
        if not os.path.exists(self.admin_creds_path):
            return None
        try:
            with open(self.admin_creds_path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
            if isinstance(data, dict) and data.get("salt") and data.get("hash"):
                return data
        except Exception:
            pass
        return None

    def get_admin_auth_status(self) -> dict[str, Any]:
        env_configured = bool(self._get_env_admin_key())
        claimed = self._load_claimed_hash() is not None
        return {
            "admin_configured": env_configured or claimed,
            "mode": "env_secret" if env_configured else ("claimed_passcode" if claimed else "setup_required"),
            "needs_first_run_setup": not env_configured and not claimed,
        }

    def setup_first_run_admin(self, passcode: str) -> str:
        if self._get_env_admin_key():
            raise ValueError("Admin passcode is already managed via RAG_ADMIN_KEY environment variable.")
        if self._load_claimed_hash() is not None:
            raise ValueError("Admin passcode has already been claimed. Please sign in.")
        cleaned = (passcode or "").strip()
        if len(cleaned) < 8:
            raise ValueError("Admin passcode must be at least 8 characters long.")

        salt = secrets.token_hex(16)
        derived = hashlib.scrypt(cleaned.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1)
        payload = {
            "salt": salt,
            "hash": base64.b64encode(derived).decode("ascii"),
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        tmp = f"{self.admin_creds_path}.tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(payload, fh)
        os.replace(tmp, self.admin_creds_path)
        return self._issue_admin_token()

    def verify_admin_passcode(self, passcode: str) -> str:
        candidate = (passcode or "").strip()
        if not candidate:
            raise ValueError("Admin passcode is required.")

        env_key = self._get_env_admin_key()
        if env_key:
            if not hmac.compare_digest(candidate.encode("utf-8"), env_key.encode("utf-8")):
                raise PermissionError("Invalid administrator passcode.")
            return self._issue_admin_token()

        claimed = self._load_claimed_hash()
        if not claimed:
            raise ValueError("Administrator passcode has not been set up yet.")

        derived = hashlib.scrypt(
            candidate.encode("utf-8"),
            salt=claimed["salt"].encode("utf-8"),
            n=16384,
            r=8,
            p=1,
        )
        expected = base64.b64decode(claimed["hash"])
        if not hmac.compare_digest(derived, expected):
            raise PermissionError("Invalid administrator passcode.")
        return self._issue_admin_token()

    def _issue_admin_token(self, ttl_seconds: int = 8 * 3600) -> str:
        exp = int(time.time()) + ttl_seconds
        nonce = secrets.token_hex(8)
        payload = f"admin.{exp}.{nonce}".encode("utf-8")
        sig = hmac.new(self._signing_secret, payload, hashlib.sha256).hexdigest()
        token_raw = f"{payload.decode('utf-8')}.{sig}"
        return base64.urlsafe_b64encode(token_raw.encode("utf-8")).decode("ascii")

    def verify_bearer_token(self, auth_header: str | None) -> bool:
        if not auth_header:
            return False
        token = auth_header.strip()
        if token.lower().startswith("bearer "):
            token = token[7:].strip()

        # Also allow direct constant-time RAG_ADMIN_KEY header match for automated scripts
        env_key = self._get_env_admin_key()
        if env_key and hmac.compare_digest(token.encode("utf-8"), env_key.encode("utf-8")):
            return True

        try:
            decoded = base64.urlsafe_b64decode(token.encode("ascii")).decode("utf-8")
            role, exp_str, nonce, sig = decoded.split(".", 3)
            if role != "admin":
                return False
            if int(exp_str) < int(time.time()):
                return False
            payload = f"{role}.{exp_str}.{nonce}".encode("utf-8")
            expected_sig = hmac.new(self._signing_secret, payload, hashlib.sha256).hexdigest()
            return hmac.compare_digest(sig, expected_sig)
        except Exception:
            return False

    # --- STATUS & DOCUMENT MANAGEMENT ---

    def get_status(self) -> dict[str, Any]:
        docs = self.vector_store.list_documents()
        return {
            "status": "ok",
            "document_count": len(docs),
            "chunk_count": self.vector_store.chunk_count(),
            "storage_mode": self.vector_store.storage_mode,
            "data_dir": self.vector_store.data_dir,
            "persistent_external_configured": self.vector_store.storage_mode
            in ("render_persistent_disk", "chroma_remote_server", "configured_persistent_dir"),
            "embedding": get_active_embedding_info(),
            "llm": get_llm_status(),
            "admin_auth": self.get_admin_auth_status(),
        }

    def ingest_document(
        self,
        raw_filename: str,
        raw_bytes: bytes,
        category: str = "General Hospital Info",
    ) -> dict[str, Any]:
        safe_name = sanitize_filename(raw_filename)
        ext = os.path.splitext(safe_name)[1].lower()
        validate_file_bytes(raw_bytes, ext)

        sha256_hash = compute_sha256(raw_bytes)
        existing = self.vector_store.find_by_hash(sha256_hash)
        if existing:
            return {
                "duplicate": True,
                "message": f"Document '{existing['filename']}' with identical content is already indexed.",
                "document": existing,
            }

        doc_id = f"doc-{uuid.uuid4().hex[:12]}"
        stored_path = self.vector_store.save_uploaded_file(doc_id, safe_name, raw_bytes)

        try:
            pages = extract_pages_from_file(stored_path, ext)
            chunks = chunk_pages(pages)
            texts = [c["text"] for c in chunks]
            embeddings, emb_info = generate_embeddings(texts, is_query=False)
            sig = f"{emb_info['provider']}:{emb_info['model']}"

            doc_meta = {
                "doc_id": doc_id,
                "filename": safe_name,
                "category": (category or "General Hospital Info").strip()[:64],
                "file_type": ext.lstrip("."),
                "size_bytes": len(raw_bytes),
                "page_count": len(pages),
                "chunk_count": len(chunks),
                "sha256": sha256_hash,
                "uploaded_at": datetime.now(timezone.utc).isoformat(),
                "stored_path": stored_path,
                "embedding_signature": sig,
            }

            self.vector_store.upsert_document_chunks(doc_meta, chunks, embeddings, sig)
            return {
                "duplicate": False,
                "message": f"Indexed {len(chunks)} chunks from '{safe_name}'.",
                "document": self._public_doc(doc_meta),
            }
        except Exception:
            if os.path.exists(stored_path):
                try:
                    os.remove(stored_path)
                except Exception:
                    pass
            raise

    def reindex_all_documents(self) -> dict[str, Any]:
        docs = self.vector_store.list_documents()
        if not docs:
            return {"reindexed_documents": 0, "total_chunks": 0}

        emb_info = get_active_embedding_info()
        sig = f"{emb_info['provider']}:{emb_info['model']}"
        self.vector_store.reset_collection_for_signature(sig)

        reindexed = 0
        total_chunks = 0
        for doc in docs:
            stored_path = doc.get("stored_path")
            if not stored_path or not os.path.exists(stored_path):
                continue
            ext = "." + (doc.get("file_type") or "txt").lower()
            pages = extract_pages_from_file(stored_path, ext)
            chunks = chunk_pages(pages)
            embeddings, emb_info = generate_embeddings([c["text"] for c in chunks], is_query=False)
            sig = f"{emb_info['provider']}:{emb_info['model']}"
            updated_meta = {
                **doc,
                "page_count": len(pages),
                "chunk_count": len(chunks),
                "embedding_signature": sig,
                "reindexed_at": datetime.now(timezone.utc).isoformat(),
            }
            self.vector_store.upsert_document_chunks(updated_meta, chunks, embeddings, sig)
            reindexed += 1
            total_chunks += len(chunks)

        return {"reindexed_documents": reindexed, "total_chunks": total_chunks, "embedding": emb_info}

    def list_public_documents(self) -> list[dict[str, Any]]:
        return [self._public_doc(d) for d in self.vector_store.list_documents()]

    def delete_document(self, doc_id: str) -> dict[str, Any] | None:
        deleted = self.vector_store.delete_document(doc_id)
        return self._public_doc(deleted) if deleted else None

    @staticmethod
    def _public_doc(doc: dict[str, Any]) -> dict[str, Any]:
        return {k: v for k, v in doc.items() if k != "stored_path"}

    # --- MULTILINGUAL RAG QUESTION ANSWERING ---

    def answer_question(
        self,
        question: str,
        language: str = "en",
        history: list[dict[str, str]] | None = None,
    ) -> dict[str, Any]:
        cleaned_question = (question or "").strip()
        if not cleaned_question:
            raise ValueError("Please enter a healthcare question.")
        if len(cleaned_question) > 1200:
            raise ValueError("Question exceeds maximum length of 1,200 characters.")
        if language not in SUPPORTED_LANGUAGES:
            language = "en"

        if self.vector_store.chunk_count() == 0:
            msg_en = (
                "No hospital documents have been uploaded yet. An authorized hospital administrator "
                "must upload hospital FAQs, department guides, or procedure documents before questions can be answered."
            )
            translated_msg = msg_en
            if language != "en":
                t_res = translate_text(msg_en, source_lang="en", target_lang=language, medical_context=True)
                translated_msg = t_res.get("translated_text") or msg_en
            return {
                "answer": translated_msg,
                "original_answer": msg_en,
                "language": language,
                "grounded": False,
                "sources": [],
                "disclaimer": HEALTHCARE_DISCLAIMER,
            }

        # Step 1: Translate non-English query into English for semantic document retrieval
        retrieval_query = cleaned_question
        if language != "en":
            q_trans = translate_text(cleaned_question, source_lang=language, target_lang="en", medical_context=True)
            if q_trans.get("translated") and q_trans.get("translated_text"):
                retrieval_query = q_trans["translated_text"]

        # Step 2: Retrieve relevant document chunks from ChromaDB
        hits, emb_info = retrieve_relevant_chunks(self.vector_store, retrieval_query, top_k=5)
        if not hits:
            unavailable_en = (
                "This information is not available in the uploaded hospital documents. "
                "Please check with the hospital reception desk or an attending healthcare professional."
            )
            out_answer = unavailable_en
            if language != "en":
                t_res = translate_text(unavailable_en, source_lang="en", target_lang=language, medical_context=True)
                out_answer = t_res.get("translated_text") or unavailable_en
            return {
                "answer": out_answer,
                "original_answer": unavailable_en,
                "language": language,
                "grounded": False,
                "sources": [],
                "disclaimer": HEALTHCARE_DISCLAIMER,
                "embedding": emb_info,
            }

        # Step 3: Generate grounded LLM answer in English
        answer_en, llm_info = generate_grounded_rag_answer(retrieval_query, hits, history=history)

        # Step 4: Translate grounded answer into patient's selected language while keeping original English text
        final_answer = answer_en
        translation_warning = None
        if language != "en":
            t_res = translate_text(answer_en, source_lang="en", target_lang=language, medical_context=True)
            if t_res.get("translated") and t_res.get("translated_text"):
                final_answer = t_res["translated_text"]
            else:
                translation_warning = t_res.get("error") or "Translation unavailable; displaying English answer."

        sources = [
            {
                "doc_id": h["doc_id"],
                "filename": h["filename"],
                "category": h["category"],
                "page": h["page"],
                "score": h["score"],
                "excerpt": h["text"][:260] + ("..." if len(h["text"]) > 260 else ""),
            }
            for h in hits
        ]

        return {
            "answer": final_answer,
            "original_answer": answer_en,
            "language": language,
            "grounded": True,
            "sources": sources,
            "disclaimer": HEALTHCARE_DISCLAIMER,
            "llm": llm_info,
            "embedding": emb_info,
            "translation_warning": translation_warning,
        }


_rag_service_instance: RagHealthcareService | None = None


def get_rag_service() -> RagHealthcareService:
    global _rag_service_instance
    if _rag_service_instance is None:
        _rag_service_instance = RagHealthcareService()
    return _rag_service_instance
