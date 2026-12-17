import json
import os
import threading
from typing import Any
import chromadb

from rag.document_processor import ensure_confined_path


def resolve_rag_data_dir() -> tuple[str, str]:
    configured = (os.environ.get("RAG_DATA_DIR") or "").strip()
    if configured:
        return configured, "configured_persistent_dir"

    render_disk = "/var/data"
    if os.path.isdir(render_disk) and os.access(render_disk, os.W_OK):
        return os.path.join(render_disk, "signcare_rag"), "render_persistent_disk"

    local_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "rag_data")
    return local_dir, "container_local_storage"


class PersistentVectorStore:
    def __init__(self):
        self.data_dir, self.storage_mode = resolve_rag_data_dir()
        self.uploads_dir = os.path.join(self.data_dir, "uploads")
        self.chroma_dir = os.path.join(self.data_dir, "chroma")
        self.manifest_path = os.path.join(self.data_dir, "documents_manifest.json")
        self._lock = threading.Lock()

        os.makedirs(self.uploads_dir, exist_ok=True)
        os.makedirs(self.chroma_dir, exist_ok=True)

        self.chroma_host = (os.environ.get("CHROMA_HOST") or "").strip()
        self.chroma_port = int(os.environ.get("CHROMA_PORT", "8000"))
        self.collection_name = os.environ.get("CHROMA_COLLECTION", "signcare_hospital_docs")

        if self.chroma_host:
            headers = {}
            api_key = (os.environ.get("CHROMA_API_KEY") or "").strip()
            if api_key:
                headers["Authorization"] = f"Bearer {api_key}"
            self.client = chromadb.HttpClient(
                host=self.chroma_host,
                port=self.chroma_port,
                headers=headers or None,
            )
            self.storage_mode = "chroma_remote_server"
        else:
            self.client = chromadb.PersistentClient(path=self.chroma_dir)

        self._collection = self.client.get_or_create_collection(
            name=self.collection_name,
            metadata={"hnsw:space": "cosine"},
        )

    def _load_manifest(self) -> dict[str, Any]:
        if not os.path.exists(self.manifest_path):
            return {"documents": {}, "embedding_signature": None}
        try:
            with open(self.manifest_path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
            if isinstance(data, dict) and isinstance(data.get("documents"), dict):
                return data
        except Exception:
            pass
        return {"documents": {}, "embedding_signature": None}

    def _save_manifest(self, data: dict[str, Any]) -> None:
        tmp_path = f"{self.manifest_path}.tmp"
        with open(tmp_path, "w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=2)
        os.replace(tmp_path, self.manifest_path)

    def get_embedding_signature(self) -> str | None:
        with self._lock:
            return self._load_manifest().get("embedding_signature")

    def list_documents(self) -> list[dict[str, Any]]:
        with self._lock:
            manifest = self._load_manifest()
            docs = list(manifest["documents"].values())
        docs.sort(key=lambda d: d.get("uploaded_at", ""), reverse=True)
        return docs

    def find_by_hash(self, sha256_hash: str) -> dict[str, Any] | None:
        with self._lock:
            manifest = self._load_manifest()
            for doc in manifest["documents"].values():
                if doc.get("sha256") == sha256_hash:
                    return doc
        return None

    def get_document(self, doc_id: str) -> dict[str, Any] | None:
        with self._lock:
            return self._load_manifest()["documents"].get(doc_id)

    def save_uploaded_file(self, doc_id: str, safe_filename: str, raw_bytes: bytes) -> str:
        stored_name = f"{doc_id}_{safe_filename}"
        target_path = ensure_confined_path(self.uploads_dir, os.path.join(self.uploads_dir, stored_name))
        with open(target_path, "wb") as fh:
            fh.write(raw_bytes)
        return target_path

    def reset_collection_for_signature(self, signature: str) -> None:
        with self._lock:
            try:
                self.client.delete_collection(name=self.collection_name)
            except Exception:
                pass
            self._collection = self.client.get_or_create_collection(
                name=self.collection_name,
                metadata={"hnsw:space": "cosine"},
            )
            manifest = self._load_manifest()
            manifest["embedding_signature"] = signature
            self._save_manifest(manifest)

    def upsert_document_chunks(
        self,
        doc_meta: dict[str, Any],
        chunks: list[dict[str, Any]],
        embeddings: list[list[float]],
        embedding_signature: str,
    ) -> None:
        doc_id = doc_meta["doc_id"]
        ids = [f"{doc_id}_chunk_{c['chunk_index']}" for c in chunks]
        documents = [c["text"] for c in chunks]
        metadatas = [
            {
                "doc_id": doc_id,
                "filename": doc_meta["filename"],
                "category": doc_meta.get("category", "General Hospital Info"),
                "page": int(c["page"]),
                "chunk_index": int(c["chunk_index"]),
            }
            for c in chunks
        ]

        with self._lock:
            manifest = self._load_manifest()
            prev_sig = manifest.get("embedding_signature")
            if prev_sig and prev_sig != embedding_signature and len(manifest["documents"]) > 0:
                raise RuntimeError(
                    f"Embedding model changed from '{prev_sig}' to '{embedding_signature}'. "
                    "Please trigger /rag/reindex as admin to re-index all documents consistently."
                )

            try:
                self._collection.delete(where={"doc_id": doc_id})
            except Exception:
                pass

            self._collection.upsert(
                ids=ids,
                embeddings=embeddings,
                documents=documents,
                metadatas=metadatas,
            )
            manifest["embedding_signature"] = embedding_signature
            manifest["documents"][doc_id] = doc_meta
            self._save_manifest(manifest)

    def delete_document(self, doc_id: str) -> dict[str, Any] | None:
        with self._lock:
            manifest = self._load_manifest()
            doc = manifest["documents"].pop(doc_id, None)
            if not doc:
                return None
            try:
                self._collection.delete(where={"doc_id": doc_id})
            except Exception:
                pass
            self._save_manifest(manifest)

        stored_path = doc.get("stored_path")
        if stored_path and os.path.exists(stored_path):
            try:
                confined = ensure_confined_path(self.uploads_dir, stored_path)
                os.remove(confined)
            except Exception:
                pass
        return doc

    def query(self, query_embedding: list[float], top_k: int = 5) -> list[dict[str, Any]]:
        count = self.chunk_count()
        if count == 0:
            return []
        n = min(top_k, count)
        res = self._collection.query(
            query_embeddings=[query_embedding],
            n_results=n,
            include=["documents", "metadatas", "distances"],
        )
        docs = (res.get("documents") or [[]])[0]
        metas = (res.get("metadatas") or [[]])[0]
        dists = (res.get("distances") or [[]])[0]

        results = []
        for text, meta, dist in zip(docs, metas, dists):
            score = max(0.0, min(1.0, 1.0 - float(dist)))
            results.append({
                "doc_id": meta.get("doc_id", ""),
                "filename": meta.get("filename", "Hospital Document"),
                "category": meta.get("category", "Hospital Information"),
                "page": meta.get("page", 1),
                "chunk_index": meta.get("chunk_index", 0),
                "score": round(score, 4),
                "text": text,
            })
        return results

    def chunk_count(self) -> int:
        try:
            return int(self._collection.count())
        except Exception:
            return 0
