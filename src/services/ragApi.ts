import {
  RagAdminAuthStatus,
  RagAskResult,
  RagDocument,
  RagStatus,
  SupportedLanguage,
} from '../types/communication';
import { resolveBackendEndpoint } from './inferenceApi';

async function parseJsonOrThrow(res: Response, fallbackMessage: string) {
  if (res.status === 404) {
    throw new Error(
      'RAG Healthcare Assistant routes are not yet active on the deployed backend. Push and redeploy backend/ on Render.'
    );
  }
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(`${fallbackMessage} (HTTP ${res.status})`);
  }
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `${fallbackMessage} (HTTP ${res.status})`);
  }
  return data;
}

export async function fetchRagStatus(): Promise<RagStatus> {
  const res = await fetch(resolveBackendEndpoint('/rag/status', '/api/rag/status'));
  return parseJsonOrThrow(res, 'Failed to check Healthcare Assistant status');
}

export async function fetchRagDocuments(): Promise<RagDocument[]> {
  const res = await fetch(resolveBackendEndpoint('/rag/documents', '/api/rag/documents'));
  const data = await parseJsonOrThrow(res, 'Failed to list hospital documents');
  return data.documents || [];
}

export async function fetchAdminAuthStatus(): Promise<RagAdminAuthStatus> {
  const res = await fetch(resolveBackendEndpoint('/rag/admin/status', '/api/rag/admin/status'));
  return parseJsonOrThrow(res, 'Failed to check admin authentication status');
}

export async function setupFirstRunAdmin(passcode: string): Promise<string> {
  const res = await fetch(resolveBackendEndpoint('/rag/admin/setup', '/api/rag/admin/setup'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode }),
  });
  const data = await parseJsonOrThrow(res, 'Failed to set administrator passcode');
  return data.token;
}

export async function loginAdmin(passcode: string): Promise<string> {
  const res = await fetch(resolveBackendEndpoint('/rag/admin/login', '/api/rag/admin/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode }),
  });
  const data = await parseJsonOrThrow(res, 'Administrator sign-in failed');
  return data.token;
}

export async function uploadHospitalDocument(
  file: File,
  category: string,
  adminToken: string
): Promise<{ duplicate: boolean; message: string; document: RagDocument }> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('category', category);

  const res = await fetch(resolveBackendEndpoint('/rag/documents', '/api/rag/documents'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
    body: formData,
  });
  return parseJsonOrThrow(res, 'Failed to upload hospital document');
}

export async function deleteHospitalDocument(docId: string, adminToken: string): Promise<void> {
  const res = await fetch(
    resolveBackendEndpoint(`/rag/documents/${encodeURIComponent(docId)}`, `/api/rag/documents/${encodeURIComponent(docId)}`),
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    }
  );
  await parseJsonOrThrow(res, 'Failed to delete hospital document');
}

export async function reindexHospitalDocuments(
  adminToken: string
): Promise<{ reindexed_documents: number; total_chunks: number }> {
  const res = await fetch(resolveBackendEndpoint('/rag/reindex', '/api/rag/reindex'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
  });
  return parseJsonOrThrow(res, 'Failed to re-index hospital knowledge base');
}

export async function askHealthcareAssistant(params: {
  question: string;
  language: SupportedLanguage;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<RagAskResult> {
  const res = await fetch(resolveBackendEndpoint('/rag/ask', '/api/rag/ask'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonOrThrow(res, 'Healthcare Assistant could not answer your question');
}
