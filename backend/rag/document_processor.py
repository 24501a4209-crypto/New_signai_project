import hashlib
import os
import re
from typing import Any
from pypdf import PdfReader
from werkzeug.utils import secure_filename

ALLOWED_EXTENSIONS = {".pdf", ".txt"}
MAX_DOCUMENT_BYTES = int(os.environ.get("RAG_MAX_FILE_BYTES", str(10 * 1024 * 1024)))  # 10 MB
DEFAULT_CHUNK_SIZE = int(os.environ.get("RAG_CHUNK_SIZE", "900"))
DEFAULT_CHUNK_OVERLAP = int(os.environ.get("RAG_CHUNK_OVERLAP", "180"))


def sanitize_filename(filename: str) -> str:
    cleaned = secure_filename(filename or "").strip()
    if not cleaned:
        raise ValueError("Invalid or empty filename.")
    ext = os.path.splitext(cleaned)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError("Unsupported file type. Only PDF (.pdf) and plain text (.txt) files are allowed.")
    return cleaned


def validate_file_bytes(raw_bytes: bytes, ext: str) -> None:
    if not raw_bytes:
        raise ValueError("Uploaded file is empty.")
    if len(raw_bytes) > MAX_DOCUMENT_BYTES:
        mb = MAX_DOCUMENT_BYTES / (1024 * 1024)
        raise ValueError(f"File exceeds maximum allowed size of {mb:.1f} MB.")
    if ext == ".pdf":
        if not raw_bytes.lstrip().startswith(b"%PDF-"):
            raise ValueError("Invalid PDF signature. Please upload a valid PDF document.")
    elif ext == ".txt":
        if b"\x00" in raw_bytes[:4096]:
            raise ValueError("Invalid TXT file (binary content detected).")


def compute_sha256(raw_bytes: bytes) -> str:
    return hashlib.sha256(raw_bytes).hexdigest()


def ensure_confined_path(base_dir: str, target_path: str) -> str:
    real_base = os.path.realpath(base_dir)
    real_target = os.path.realpath(target_path)
    if not real_target.startswith(real_base + os.sep):
        raise ValueError("Resolved file path escapes the authorized storage directory.")
    return real_target


def clean_extracted_text(text: str) -> str:
    # Strip control characters except newlines/tabs, collapse excessive whitespace
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", text)
    cleaned = re.sub(r"[ \t]+", " ", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def extract_pages_from_file(file_path: str, ext: str) -> list[dict[str, Any]]:
    pages: list[dict[str, Any]] = []
    if ext == ".pdf":
        reader = PdfReader(file_path)
        for page_num, page in enumerate(reader.pages, start=1):
            raw_text = page.extract_text() or ""
            cleaned = clean_extracted_text(raw_text)
            if cleaned:
                pages.append({"page": page_num, "text": cleaned})
    elif ext == ".txt":
        with open(file_path, "rb") as fh:
            raw = fh.read()
        try:
            decoded = raw.decode("utf-8")
        except UnicodeDecodeError:
            decoded = raw.decode("latin-1")
        cleaned = clean_extracted_text(decoded)
        if cleaned:
            pages.append({"page": 1, "text": cleaned})
    else:
        raise ValueError("Unsupported file extension.")

    if not pages:
        raise ValueError("No readable text could be extracted from the uploaded document.")
    return pages


def chunk_pages(
    pages: list[dict[str, Any]],
    chunk_size: int = DEFAULT_CHUNK_SIZE,
    chunk_overlap: int = DEFAULT_CHUNK_OVERLAP,
) -> list[dict[str, Any]]:
    chunks: list[dict[str, Any]] = []
    chunk_idx = 0

    for page_entry in pages:
        page_num = page_entry["page"]
        text = page_entry["text"]
        if len(text) <= chunk_size:
            chunks.append({
                "chunk_index": chunk_idx,
                "page": page_num,
                "text": text,
            })
            chunk_idx += 1
            continue

        start = 0
        text_len = len(text)
        while start < text_len:
            end = min(text_len, start + chunk_size)
            if end < text_len:
                # Prefer breaking on paragraph or sentence boundary
                para_break = text.rfind("\n\n", start + chunk_size // 2, end)
                sent_break = text.rfind(". ", start + chunk_size // 2, end)
                space_break = text.rfind(" ", start + chunk_size // 2, end)
                if para_break != -1:
                    end = para_break + 2
                elif sent_break != -1:
                    end = sent_break + 2
                elif space_break != -1:
                    end = space_break + 1

            piece = text[start:end].strip()
            if piece:
                chunks.append({
                    "chunk_index": chunk_idx,
                    "page": page_num,
                    "text": piece,
                })
                chunk_idx += 1

            if end >= text_len:
                break
            next_start = max(start + 1, end - chunk_overlap)
            start = next_start

    return chunks
