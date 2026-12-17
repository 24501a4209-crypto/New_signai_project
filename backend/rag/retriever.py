from typing import Any
from rag.embeddings import generate_embeddings
from rag.vector_store import PersistentVectorStore

MIN_RELEVANCE_SCORE = 0.22


def retrieve_relevant_chunks(
    vector_store: PersistentVectorStore,
    query_text: str,
    top_k: int = 5,
) -> tuple[list[dict[str, Any]], dict]:
    if not query_text.strip():
        return [], {}
    if vector_store.chunk_count() == 0:
        return [], {}

    query_vectors, emb_info = generate_embeddings([query_text.strip()], is_query=True)
    raw_hits = vector_store.query(query_vectors[0], top_k=top_k)

    # Filter extremely weak/unrelated chunks while preserving top semantic hits
    relevant = [hit for hit in raw_hits if hit["score"] >= MIN_RELEVANCE_SCORE]
    return relevant, emb_info
