import { LookupPersonSuggestion } from '../services/celebrityLookup';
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
  portraitVersion?: string;
}

export interface GitPublishStatus {
  hasGit: boolean;
  branch: string | null;
  remoteUrl: string | null;
  hasUpstream: boolean;
  aheadCount: number;
  userName: string | null;
  userEmail: string | null;
  pendingCardFiles: string[];
  otherDirtyCount: number;
  repoUrl: string | null;
  actionsUrl: string | null;
  pagesUrl: string | null;
}

export interface GitPublishResult {
  ok: true;
  committed: boolean;
  commitHash?: string | null;
  headSha?: string | null;
  pushed: boolean;
  upToDate: boolean;
  message: string;
  status: GitPublishStatus;
}

export interface GitDeployStatus {
  ok: true;
  state: 'waiting_for_workflow' | 'queued' | 'in_progress' | 'success' | 'failure' | 'unavailable';
  conclusion?: string | null;
  failedJob?: string | null;
  branch?: string;
  runId?: number;
  htmlUrl?: string | null;
  actionsUrl?: string | null;
  pagesUrl?: string | null;
  buildConclusion?: string | null;
  deployConclusion?: string | null;
  message: string;
}

export class EditorApiError extends Error {
  readonly status: number;
  readonly issues: SchemaValidationIssue[];
  readonly details?: string;
  readonly code?: string;

  constructor(
    message: string,
    status: number,
    issues: SchemaValidationIssue[] = [],
    details?: string,
    code?: string,
  ) {
    super(message);
    this.name = 'EditorApiError';
    this.status = status;
    this.issues = issues;
    this.details = details;
    this.code = code;
  }
}

async function parseErrorResponse(res: Response): Promise<never> {
  let message = `请求失败 (${res.status})`;
  let issues: SchemaValidationIssue[] = [];
  let details: string | undefined;
  let code: string | undefined;
  try {
    const body = (await res.json()) as {
      error?: string;
      issues?: SchemaValidationIssue[];
      details?: string;
      code?: string;
    };
    if (body.error) message = body.error;
    if (Array.isArray(body.issues)) issues = body.issues;
    if (typeof body.details === 'string') details = body.details;
    if (typeof body.code === 'string') code = body.code;
  } catch {
    // 忽略非 JSON 错误体
  }
  throw new EditorApiError(message, res.status, issues, details, code);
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

export async function fetchGitPublishStatus(): Promise<GitPublishStatus> {
  const res = await fetch('/api/editor/git/status', { cache: 'no-store' });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as GitPublishStatus;
}

export async function setupGitRemote(payload: {
  remoteUrl?: string;
  userName?: string;
  userEmail?: string;
}): Promise<{ ok: true; status: GitPublishStatus }> {
  const res = await fetch('/api/editor/git/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as { ok: true; status: GitPublishStatus };
}

export async function publishCardPoolToGitHub(payload: {
  commitMessage?: string;
}): Promise<GitPublishResult> {
  const res = await fetch('/api/editor/git/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as GitPublishResult;
}

export async function fetchGitDeployStatus(params: {
  sha?: string | null;
  branch?: string | null;
}): Promise<GitDeployStatus> {
  const search = new URLSearchParams();
  if (params.sha) search.set('sha', params.sha);
  if (params.branch) search.set('branch', params.branch);
  const query = search.toString();
  const res = await fetch(`/api/editor/git/deploy-status${query ? `?${query}` : ''}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as GitDeployStatus;
}

export interface AiLookupConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface LookupPersonResponse {
  ok: true;
  source: 'wikipedia' | 'ai';
  suggestion: LookupPersonSuggestion;
  summary: string;
}

export async function lookupPersonFromWeb(payload: {
  name: string;
  rarity: 'S' | 'F';
  aiConfig?: Partial<AiLookupConfig>;
}): Promise<LookupPersonResponse> {
  const res = await fetch('/api/editor/lookup-person', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    await parseErrorResponse(res);
  }
  return (await res.json()) as LookupPersonResponse;
}
