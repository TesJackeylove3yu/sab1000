import { SchemaValidationIssue } from '../services/celebritySchema';
import { CelebrityTemplate } from '../types/card';

export interface DiskPortraitInfo {
  id: string;
  url: string;
  size: number;
  updatedAt: number;
}

export interface EditorServerState {
  templates: CelebrityTemplate[];
  portraits: DiskPortraitInfo[];
}

export interface SaveCelebritiesPayload {
  templates: CelebrityTemplate[];
  renamePortraits?: Array<{ fromId: string; toId: string }>;
  deletePortraitIds?: string[];
}

export interface SaveCelebritiesResponse {
  ok: true;
  templates: CelebrityTemplate[];
  portraits: DiskPortraitInfo[];
}

export interface UploadPortraitResponse {
  ok: true;
  id: string;
  url: string;
  size: number;
  updatedAt: number;
}

export class EditorApiError extends Error {
  readonly status: number;
  readonly issues: SchemaValidationIssue[];

  constructor(message: string, status: number, issues: SchemaValidationIssue[] = []) {
    super(message);
    this.name = 'EditorApiError';
    this.status = status;
    this.issues = issues;
  }
}

async function parseErrorResponse(res: Response): Promise<never> {
  let message = `请求失败 (${res.status})`;
  let issues: SchemaValidationIssue[] = [];
  try {
    const body = (await res.json()) as {
      error?: string;
      issues?: SchemaValidationIssue[];
    };
    if (body.error) message = body.error;
    if (Array.isArray(body.issues)) issues = body.issues;
  } catch {
    // 忽略非 JSON 错误体
  }
  throw new EditorApiError(message, res.status, issues);
}

export async function fetchEditorState(): Promise<EditorServerState> {
  const res = await fetch('/api/editor/state', { cache: 'no-store' });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as EditorServerState;
}

export async function saveCelebritiesToDisk(
  payload: SaveCelebritiesPayload,
): Promise<SaveCelebritiesResponse> {
  const res = await fetch('/api/editor/celebrities', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as SaveCelebritiesResponse;
}

export async function uploadPortraitWebp(
  id: string,
  dataUrl: string,
): Promise<UploadPortraitResponse> {
  const res = await fetch('/api/editor/portrait', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, dataUrl }),
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as UploadPortraitResponse;
}

export async function deletePortraitFile(id: string): Promise<void> {
  const res = await fetch(`/api/editor/portrait/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
}
