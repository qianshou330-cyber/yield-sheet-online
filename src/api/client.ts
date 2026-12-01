import {
  applyAddMonth,
  applyAddPlan,
  applyAddRow,
  applyDeleteMonth,
  applyDeletePlan,
  applyDeleteRow,
  applyMarketRowPatch,
  applyPlanPatch,
  applySettingsPatch,
  applySnapshotReplace,
  applyUpdateMonth,
  type AddMonthPayload,
  type AddPlanPayload,
  type MarketRowPatchPayload,
  type PlanPatchPayload,
  type UpdateMonthPayload,
} from '../../shared/mutations.ts';
import { CURRENT_APP_VERSION } from '../../shared/releaseNotes.ts';
import { createSeedWorkbook, normalizeWorkbook } from '../../shared/seedData.ts';
import type {
  HealthResponse,
  HistoryEntry,
  RealtimeTransport,
  RoundingMode,
  RowType,
  SsePresenceEvent,
  SseUpdateEvent,
  TierId,
  WorkbookSnapshotResponse,
  WorkbookState,
} from '../../shared/types.ts';
import {
  fetchGitHubWorkbook,
  listGitHubHistory,
  readGitHubConfig,
  saveGitHubWorkbook,
  type GitHubCommitHistoryEntry,
} from './githubSync.ts';

export const CLIENT_ID = `client-${Math.random().toString(36).slice(2, 10)}`;
export type StorageMode = 'server' | 'github' | 'local';
export type GitHubSyncStatus = 'synced' | 'pending' | 'syncing' | 'error' | 'readonly';

const LOCAL_STATE_KEY = 'yield_sheet_online_state_v1';
const LOCAL_HISTORY_KEY = 'yield_sheet_online_history_v1';
const LOCAL_DIRTY_KEY = 'yield_sheet_github_dirty_v1';
const CLOUD_API_BASE_KEY = 'yield_sheet_cloud_api_v1';
const MAX_LOCAL_HISTORY = 50;
const HEALTH_TIMEOUT_MS = 8000;
const SERVER_RECONCILE_INTERVAL_MS = 20000;
const GITHUB_DEBOUNCE_MS = 900;

interface LocalStoredState {
  version: number;
  updatedAt: string;
  workbook: WorkbookState;
}

interface LocalHistoryRecord extends HistoryEntry {
  workbook: WorkbookState;
}

export interface StorageConnectionInfo {
  mode: StorageMode;
  realtime: RealtimeTransport;
  apiBase: string;
  storageLabel: string;
  githubRepo?: string;
  githubCanWrite?: boolean;
  githubSyncStatus?: GitHubSyncStatus;
  githubSyncError?: string | null;
  hasUnsyncedLocalEdits?: boolean;
  localWriteError: string | null;
}

type ConnectionListener = (info: StorageConnectionInfo) => void;

let detectedConnection: StorageConnectionInfo | null = null;
let modeDetectPromise: Promise<StorageConnectionInfo> | null = null;
let lastLocalWriteError: string | null = null;
let lastGitHubSha: string | null = null;
let githubPushTimer: number | null = null;
let githubPushInFlight: Promise<void> | null = null;
let pendingGitHubSummary = '更新表格数据';
let cachedGitHubHistory: GitHubCommitHistoryEntry[] = [];
const connectionListeners = new Set<ConnectionListener>();

function emitConnectionUpdate(): void {
  if (!detectedConnection) return;
  const snapshot = { ...detectedConnection };
  for (const listener of connectionListeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeConnectionInfo(listener: ConnectionListener): () => void {
  connectionListeners.add(listener);
  if (detectedConnection) {
    listener({ ...detectedConnection });
  }
  return () => {
    connectionListeners.delete(listener);
  };
}

function setLocalDirty(dirty: boolean): void {
  try {
    if (dirty) {
      localStorage.setItem(LOCAL_DIRTY_KEY, '1');
    } else {
      localStorage.removeItem(LOCAL_DIRTY_KEY);
    }
  } catch {
    // ignore
  }
  if (detectedConnection) {
    detectedConnection = {
      ...detectedConnection,
      hasUnsyncedLocalEdits: dirty,
    };
    emitConnectionUpdate();
  }
}

function isLocalDirty(): boolean {
  try {
    return localStorage.getItem(LOCAL_DIRTY_KEY) === '1';
  } catch {
    return false;
  }
}

export function hasPendingGitHubSync(): boolean {
  return githubPushTimer !== null || githubPushInFlight !== null;
}

export function normalizeApiBase(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    }
  } catch {
    // invalid URL ignored
  }
  return '';
}

function absorbApiQueryParam(): void {
  try {
    const url = new URL(window.location.href);
    const param = url.searchParams.get('api');
    if (param !== null) {
      const normalized = normalizeApiBase(param);
      if (normalized) {
        localStorage.setItem(CLOUD_API_BASE_KEY, normalized);
      } else if (param.trim() === '' || param.trim().toLowerCase() === 'reset') {
        localStorage.removeItem(CLOUD_API_BASE_KEY);
      }
      url.searchParams.delete('api');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // ignore storage/history errors
  }
}

export function getBuildApiBase(): string {
  return normalizeApiBase(import.meta.env.VITE_API_BASE);
}

export function getSavedCustomApiBase(): string {
  try {
    return normalizeApiBase(localStorage.getItem(CLOUD_API_BASE_KEY));
  } catch {
    return '';
  }
}

export function setCustomApiBase(rawUrl: string): string {
  const normalized = normalizeApiBase(rawUrl);
  try {
    if (normalized) {
      localStorage.setItem(CLOUD_API_BASE_KEY, normalized);
    } else {
      localStorage.removeItem(CLOUD_API_BASE_KEY);
    }
  } catch {
    // ignore
  }
  resetStorageDetection();
  return normalized;
}

export function getEffectiveApiBase(): string {
  absorbApiQueryParam();
  return getSavedCustomApiBase() || getBuildApiBase() || '';
}

export function resetStorageDetection(): void {
  detectedConnection = null;
  modeDetectPromise = null;
  lastGitHubSha = null;
}

export function getLastLocalWriteError(): string | null {
  return lastLocalWriteError;
}

export function resolveSameOriginApiUrl(path: string, pathnameOverride?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const pathname =
    pathnameOverride ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  if (!pathname || pathname === '/') return normalizedPath;
  const baseDir = pathname.endsWith('/') ? pathname : pathname.replace(/[^/]*$/, '');
  if (!baseDir || baseDir === '/') return normalizedPath;
  return `${baseDir}${normalizedPath.replace(/^\/+/, '')}`;
}

function buildApiUrl(path: string, apiBase = getEffectiveApiBase()): string {
  return apiBase ? `${apiBase}${path}` : resolveSameOriginApiUrl(path);
}

function buildWebSocketUrl(apiBase: string): string {
  if (apiBase) {
    const u = new URL(apiBase);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = `${u.pathname.replace(/\/+$/, '')}/api/ws`;
    return u.toString();
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${resolveSameOriginApiUrl('/api/ws')}`;
}

export async function probeBackendHealth(
  candidateBase: string,
): Promise<{ ok: boolean; info?: HealthResponse; error?: string }> {
  const normalized = normalizeApiBase(candidateBase);
  const url = buildApiUrl('/api/health', normalized);
  try {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    const res = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
    });
    globalThis.clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      return { ok: false, error: '目标地址不是有效的收益表 API 服务' };
    }
    const data = (await res.json()) as HealthResponse;
    if (data.ok === true) {
      return { ok: true, info: data };
    }
    return { ok: false, error: '服务健康检查未通过' };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error && err.name === 'AbortError' ? '连接超时' : '无法连接到该地址',
    };
  }
}

export async function probeBackendHealthWithRetry(
  candidateBase: string,
  retries = 1,
  retryDelayMs = 600,
): Promise<{ ok: boolean; info?: HealthResponse; error?: string }> {
  let result = await probeBackendHealth(candidateBase);
  for (let attempt = 0; !result.ok && attempt < retries; attempt += 1) {
    const delay = retryDelayMs * (attempt + 1);
    await new Promise<void>((resolve) => {
      globalThis.setTimeout(resolve, delay);
    });
    result = await probeBackendHealth(candidateBase);
  }
  return result;
}

export function isStaticGitHubPagesHost(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.toLowerCase().endsWith('.github.io');
}

export function isSelfHostedServerOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return !isStaticGitHubPagesHost();
}

export async function detectConnection(): Promise<StorageConnectionInfo> {
  if (detectedConnection) return detectedConnection;
  if (!modeDetectPromise) {
    modeDetectPromise = (async () => {
      const apiBase = getEffectiveApiBase();
      const selfHosted = isSelfHostedServerOrigin();
      const shouldProbeServer = Boolean(apiBase) || selfHosted;

      if (shouldProbeServer) {
        const probed = await probeBackendHealthWithRetry(apiBase, selfHosted ? 2 : 1);
        if (probed.ok && probed.info) {
          const realtime: RealtimeTransport =
            probed.info.realtime === 'ws' || probed.info.realtime === 'sse'
              ? probed.info.realtime
              : 'sse';
          detectedConnection = {
            mode: 'server',
            realtime,
            apiBase,
            storageLabel: probed.info.storage || 'cloud-sqlite',
            localWriteError: null,
          };
          emitConnectionUpdate();
          return detectedConnection;
        }

        // On a self-hosted server (e.g. user's own VPS), never silently fall back to GitHub
        // or browser localStorage — keep the user's server as the single authoritative store.
        if (selfHosted && !apiBase) {
          modeDetectPromise = null;
          throw new Error(
            `暂时无法连接到服务器（${probed.error || '网络波动'}），请检查网络后点击重试`,
          );
        }
      }

      const ghConfig = readGitHubConfig();
      if (ghConfig.enabled && ghConfig.owner && ghConfig.repo) {
        const canWrite = Boolean(ghConfig.token.trim());
        detectedConnection = {
          mode: 'github',
          realtime: 'none',
          apiBase: '',
          storageLabel: `github:${ghConfig.owner}/${ghConfig.repo}`,
          githubRepo: `${ghConfig.owner}/${ghConfig.repo}`,
          githubCanWrite: canWrite,
          githubSyncStatus: canWrite ? (isLocalDirty() ? 'pending' : 'synced') : 'readonly',
          githubSyncError: null,
          hasUnsyncedLocalEdits: isLocalDirty(),
          localWriteError: lastLocalWriteError,
        };
        emitConnectionUpdate();
        return detectedConnection;
      }

      detectedConnection = {
        mode: 'local',
        realtime: 'none',
        apiBase,
        storageLabel: 'browser-localstorage',
        localWriteError: lastLocalWriteError,
      };
      emitConnectionUpdate();
      return detectedConnection;
    })();
  }
  return modeDetectPromise;
}

export async function detectStorageMode(): Promise<StorageMode> {
  const conn = await detectConnection();
  return conn.mode;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function encodeShareHash(workbook: WorkbookState): Promise<string> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(workbook));
  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    await writer.write(jsonBytes);
    await writer.close();
    const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    return `#s=z.${toBase64Url(compressed)}`;
  }
  return `#s=b.${toBase64Url(jsonBytes)}`;
}

export async function decodeShareHash(hash: string): Promise<WorkbookState | null> {
  if (!hash.startsWith('#s=')) return null;
  try {
    const raw = hash.slice(3);
    let jsonText = '';
    if (raw.startsWith('z.') && typeof DecompressionStream !== 'undefined') {
      const bytes = fromBase64Url(raw.slice(2));
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      await writer.write(bytes);
      await writer.close();
      jsonText = await new Response(ds.readable).text();
    } else if (raw.startsWith('b.')) {
      jsonText = new TextDecoder().decode(fromBase64Url(raw.slice(2)));
    } else {
      return null;
    }
    const parsed = JSON.parse(jsonText) as WorkbookState;
    const hasMonths = Array.isArray(parsed?.months) && parsed.months.length > 0;
    const hasLegacy = Array.isArray(parsed?.marketRows) && Array.isArray(parsed?.plans);
    if (parsed && (hasMonths || hasLegacy)) {
      return normalizeWorkbook(parsed);
    }
    return null;
  } catch {
    return null;
  }
}

export function clearShareHashFromUrl(): void {
  try {
    if (window.location.hash.startsWith('#s=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  } catch {
    // ignore
  }
}

function readLocalHistory(): LocalHistoryRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalHistoryRecord[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function writeLocalState(
  state: LocalStoredState,
  summary: string,
  recordHistory = true,
): { ok: boolean; error: string | null } {
  const serializedState = JSON.stringify(state);
  try {
    localStorage.setItem(LOCAL_STATE_KEY, serializedState);
  } catch {
    try {
      localStorage.removeItem(LOCAL_HISTORY_KEY);
      localStorage.setItem(LOCAL_STATE_KEY, serializedState);
    } catch {
      lastLocalWriteError = '浏览器本地存储不可用或空间已满（无痕/受限模式刷新后将丢失数据）';
      return { ok: false, error: lastLocalWriteError };
    }
  }

  lastLocalWriteError = null;

  if (recordHistory) {
    const existingHistory = readLocalHistory();
    const nextId = (existingHistory[0]?.id ?? 0) + 1;
    const fullHistory: LocalHistoryRecord[] = [
      {
        id: nextId,
        version: state.version,
        summary,
        createdAt: state.updatedAt,
        workbook: state.workbook,
      },
      ...existingHistory,
    ];

    for (const limit of [MAX_LOCAL_HISTORY, 20, 8, 2, 0]) {
      try {
        if (limit === 0) {
          localStorage.removeItem(LOCAL_HISTORY_KEY);
        } else {
          localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(fullHistory.slice(0, limit)));
        }
        break;
      } catch {
        // retry with smaller history slice
      }
    }
  }

  return { ok: true, error: null };
}

function readLocalStateRaw(): LocalStoredState | null {
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalStoredState;
      const hasMonths =
        Array.isArray(parsed?.workbook?.months) && parsed.workbook.months.length > 0;
      const hasLegacy =
        Array.isArray(parsed?.workbook?.marketRows) && Array.isArray(parsed?.workbook?.plans);
      if (parsed?.workbook && (hasMonths || hasLegacy)) {
        return {
          version: Number(parsed.version) || 1,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
          workbook: normalizeWorkbook(parsed.workbook),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function readLocalState(): LocalStoredState {
  const existing = readLocalStateRaw();
  if (existing) return existing;

  const initial: LocalStoredState = {
    version: 1,
    updatedAt: new Date().toISOString(),
    workbook: createSeedWorkbook(),
  };
  writeLocalState(initial, '初始化 11 月与 12 月预置收益表');
  return initial;
}

function broadcastLocalTabUpdate(event: SseUpdateEvent): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel('yield-sheet-online');
    ch.postMessage(event);
    ch.close();
  } catch {
    // ignore
  }
}

export async function flushGitHubSyncNow(overrideSummary?: string): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (githubPushTimer !== null) {
    window.clearTimeout(githubPushTimer);
    githubPushTimer = null;
  }

  const cfg = readGitHubConfig();
  if (!cfg.enabled || !cfg.token.trim()) {
    return { ok: false, error: '尚未填写 GitHub Token' };
  }

  if (githubPushInFlight) {
    await githubPushInFlight;
  }

  const current = readLocalState();
  const summary = overrideSummary || pendingGitHubSummary || '更新收益表数据';

  if (detectedConnection && detectedConnection.mode === 'github') {
    detectedConnection = {
      ...detectedConnection,
      githubSyncStatus: 'syncing',
      githubSyncError: null,
    };
    emitConnectionUpdate();
  }

  let result: { ok: boolean; error?: string } = { ok: true };
  const task = (async () => {
    try {
      const saved = await saveGitHubWorkbook(
        cfg,
        {
          version: current.version,
          updatedAt: current.updatedAt,
          summary,
          workbook: current.workbook,
        },
        summary,
        lastGitHubSha,
      );
      lastGitHubSha = saved.sha;
      setLocalDirty(false);
      if (detectedConnection && detectedConnection.mode === 'github') {
        detectedConnection = {
          ...detectedConnection,
          githubSyncStatus: 'synced',
          githubSyncError: null,
          hasUnsyncedLocalEdits: false,
        };
        emitConnectionUpdate();
      }
      result = { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub 云端同步失败';
      if (detectedConnection && detectedConnection.mode === 'github') {
        detectedConnection = {
          ...detectedConnection,
          githubSyncStatus: 'error',
          githubSyncError: msg,
        };
        emitConnectionUpdate();
      }
      result = { ok: false, error: msg };
    } finally {
      githubPushInFlight = null;
    }
  })();

  githubPushInFlight = task;
  await task;
  return result;
}

function scheduleGitHubPush(summary: string): void {
  pendingGitHubSummary = summary;
  const cfg = readGitHubConfig();
  if (!cfg.enabled) return;

  setLocalDirty(true);

  if (!cfg.token.trim()) {
    if (detectedConnection && detectedConnection.mode === 'github') {
      detectedConnection = {
        ...detectedConnection,
        githubCanWrite: false,
        githubSyncStatus: 'readonly',
        hasUnsyncedLocalEdits: true,
      };
      emitConnectionUpdate();
    }
    return;
  }

  if (detectedConnection && detectedConnection.mode === 'github') {
    detectedConnection = {
      ...detectedConnection,
      githubCanWrite: true,
      githubSyncStatus: 'pending',
      githubSyncError: null,
    };
    emitConnectionUpdate();
  }

  if (githubPushTimer !== null) {
    window.clearTimeout(githubPushTimer);
  }
  githubPushTimer = window.setTimeout(() => {
    githubPushTimer = null;
    void flushGitHubSyncNow(pendingGitHubSummary);
  }, GITHUB_DEBOUNCE_MS);
}

function mutateLocal(
  defaultSummary: string,
  mutator: (draft: WorkbookState) => string | void,
  meta?: {
    monthId?: string;
    rowId?: string;
    planId?: string;
    tierId?: TierId;
    field?: string;
  },
): WorkbookSnapshotResponse {
  const current = readLocalState();
  const draft = structuredClone(current.workbook);
  const ret = mutator(draft);
  const summary = typeof ret === 'string' && ret.trim() ? ret.trim() : defaultSummary;
  const normalized = normalizeWorkbook(draft);
  const next: LocalStoredState = {
    version: current.version + 1,
    updatedAt: new Date().toISOString(),
    workbook: normalized,
  };
  const writeResult = writeLocalState(next, summary);

  if (detectedConnection && detectedConnection.mode !== 'server') {
    detectedConnection = {
      ...detectedConnection,
      localWriteError: writeResult.error,
    };
    emitConnectionUpdate();
  }

  broadcastLocalTabUpdate({
    type: 'workbook_updated',
    version: next.version,
    updatedAt: next.updatedAt,
    summary,
    clientId: CLIENT_ID,
    changedMonthId: meta?.monthId,
    changedRowId: meta?.rowId,
    changedPlanId: meta?.planId,
    changedTierId: meta?.tierId,
    changedField: meta?.field,
    workbook: next.workbook,
  });

  if (detectedConnection?.mode === 'github') {
    scheduleGitHubPush(summary);
  } else if (!writeResult.ok && writeResult.error) {
    throw new Error(writeResult.error);
  }

  return {
    version: next.version,
    updatedAt: next.updatedAt,
    onlineCount: 1,
    workbook: next.workbook,
  };
}

async function requestJson<T>(
  path: string,
  init?: RequestInit,
  options?: { keepalive?: boolean },
): Promise<T> {
  const conn = await detectConnection();
  const url = buildApiUrl(path, conn.apiBase);
  const bodyStr = typeof init?.body === 'string' ? init.body : undefined;
  const useKeepalive =
    options?.keepalive === true && (!bodyStr || bodyStr.length < 56 * 1024);

  const res = await fetch(url, {
    ...init,
    cache: 'no-store',
    keepalive: useKeepalive,
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Id': CLIENT_ID,
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // ignore non-json error
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export function exportWorkbookToJsonFile(workbook: WorkbookState, fileNameBase: string): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'yield-sheet-online',
    schemaVersion: 2,
    workbook: normalizeWorkbook(workbook),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileNameBase}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseBackupJsonText(text: string): WorkbookState {
  const parsed = JSON.parse(text) as { workbook?: WorkbookState } & Partial<WorkbookState>;
  const candidate = parsed?.workbook ?? (parsed as WorkbookState);
  const hasMonths = Array.isArray(candidate?.months) && candidate.months.length > 0;
  const hasLegacy = Array.isArray(candidate?.marketRows) && Array.isArray(candidate?.plans);
  if (!candidate || (!hasMonths && !hasLegacy)) {
    throw new Error('备份文件格式无效，请选择本工具导出的 JSON 备份');
  }
  return normalizeWorkbook(candidate);
}

export const api = {
  getWorkbook: async (): Promise<
    WorkbookSnapshotResponse & {
      connection: StorageConnectionInfo;
      pendingShareWorkbook?: WorkbookState;
    }
  > => {
    const conn = await detectConnection();
    const shared = await decodeShareHash(window.location.hash);

    if (conn.mode === 'server') {
      const snap = await requestJson<WorkbookSnapshotResponse>('/api/workbook');
      const normalized = normalizeWorkbook(snap.workbook);
      return {
        ...snap,
        workbook: normalized,
        connection: conn,
        pendingShareWorkbook: shared ?? undefined,
      };
    }

    if (conn.mode === 'github') {
      const cfg = readGitHubConfig();
      const localExisting = readLocalStateRaw();
      const dirty = isLocalDirty();

      try {
        const remote = await fetchGitHubWorkbook(cfg);
        lastGitHubSha = remote.sha;

        if (remote.payload) {
          const useLocalDirty =
            dirty && localExisting && localExisting.version > remote.payload.version;
          const chosen: LocalStoredState = useLocalDirty
            ? localExisting
            : {
                version: remote.payload.version,
                updatedAt: remote.payload.updatedAt,
                workbook: remote.payload.workbook,
              };

          if (!useLocalDirty) {
            writeLocalState(chosen, '从 GitHub 云端同步最新数据', false);
            setLocalDirty(false);
          }

          const updatedConn: StorageConnectionInfo = {
            ...conn,
            githubCanWrite: Boolean(cfg.token.trim()),
            githubSyncStatus: cfg.token.trim()
              ? useLocalDirty
                ? 'pending'
                : 'synced'
              : 'readonly',
            githubSyncError: null,
            hasUnsyncedLocalEdits: Boolean(useLocalDirty),
            localWriteError: lastLocalWriteError,
          };
          detectedConnection = updatedConn;
          emitConnectionUpdate();

          if (useLocalDirty && cfg.token.trim()) {
            scheduleGitHubPush('同步离线修改至 GitHub');
          }

          return {
            ...chosen,
            onlineCount: 1,
            connection: updatedConn,
            pendingShareWorkbook: shared ?? undefined,
          };
        }

        // data/workbook.json does not exist in repo yet -> seed locally and push once if token configured
        const local = readLocalState();
        const updatedConn: StorageConnectionInfo = {
          ...conn,
          githubCanWrite: Boolean(cfg.token.trim()),
          githubSyncStatus: cfg.token.trim() ? 'pending' : 'readonly',
          githubSyncError: null,
          localWriteError: lastLocalWriteError,
        };
        detectedConnection = updatedConn;
        emitConnectionUpdate();
        return {
          ...local,
          onlineCount: 1,
          connection: updatedConn,
          pendingShareWorkbook: shared ?? undefined,
        };
      } catch (err) {
        const local = readLocalState();
        const errMsg = err instanceof Error ? err.message : '拉取 GitHub 云端数据失败';
        const updatedConn: StorageConnectionInfo = {
          ...conn,
          githubSyncStatus: 'error',
          githubSyncError: errMsg,
          localWriteError: lastLocalWriteError,
        };
        detectedConnection = updatedConn;
        emitConnectionUpdate();
        return {
          ...local,
          onlineCount: 1,
          connection: updatedConn,
          pendingShareWorkbook: shared ?? undefined,
        };
      }
    }

    const local = readLocalState();
    if (shared && local.version <= 1) {
      const next: LocalStoredState = {
        version: local.version + 1,
        updatedAt: new Date().toISOString(),
        workbook: shared,
      };
      writeLocalState(next, '从分享链接导入数据');
      clearShareHashFromUrl();
      return {
        ...next,
        onlineCount: 1,
        connection: { ...conn, localWriteError: lastLocalWriteError },
      };
    }

    return {
      ...local,
      onlineCount: 1,
      connection: { ...conn, localWriteError: lastLocalWriteError },
      pendingShareWorkbook: shared ?? undefined,
    };
  },

  patchMarketRow: async (
    rowId: string,
    payload: MarketRowPatchPayload,
  ): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>(
        `/api/workbook/market/${encodeURIComponent(rowId)}`,
        { method: 'PATCH', body: JSON.stringify(payload) },
        { keepalive: true },
      );
    }

    return mutateLocal(
      '更新每日行情',
      (draft) => applyMarketRowPatch(draft, rowId, payload).summary,
      { monthId: payload.monthId, rowId, field: 'market' },
    );
  },

  addRow: async (payload: {
    monthId?: string;
    dateLabel?: string;
    rowType?: RowType;
  }): Promise<WorkbookSnapshotResponse & { createdRowId: string }> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse & { createdRowId: string }>(
        '/api/workbook/rows',
        { method: 'POST', body: JSON.stringify(payload) },
        { keepalive: true },
      );
    }

    let createdRowId = '';
    const res = mutateLocal(
      '新增日期行',
      (draft) => {
        const result = applyAddRow(draft, payload);
        createdRowId = result.createdRowId;
        return result.summary;
      },
      { monthId: payload.monthId, field: 'rowAdded' },
    );
    return { ...res, createdRowId };
  },

  deleteRow: async (
    rowId: string,
    monthId?: string,
  ): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      const qs = monthId ? `?monthId=${encodeURIComponent(monthId)}` : '';
      return requestJson<WorkbookSnapshotResponse>(
        `/api/workbook/rows/${encodeURIComponent(rowId)}${qs}`,
        { method: 'DELETE' },
        { keepalive: true },
      );
    }

    return mutateLocal(
      '删除日期行',
      (draft) => applyDeleteRow(draft, rowId, monthId).summary,
      { monthId, field: 'rowDeleted' },
    );
  },

  patchPlan: async (
    planId: string,
    payload: PlanPatchPayload,
  ): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>(
        `/api/workbook/plan/${encodeURIComponent(planId)}`,
        { method: 'PATCH', body: JSON.stringify(payload) },
        { keepalive: true },
      );
    }

    return mutateLocal(
      '更新本金方案',
      (draft) => applyPlanPatch(draft, planId, payload).summary,
      { monthId: payload.monthId, planId, tierId: payload.tierId, rowId: payload.rowId },
    );
  },

  addPlan: async (
    payload: AddPlanPayload,
  ): Promise<WorkbookSnapshotResponse & { createdPlanId: string }> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse & { createdPlanId: string }>(
        '/api/workbook/plans',
        { method: 'POST', body: JSON.stringify(payload) },
        { keepalive: true },
      );
    }

    let createdPlanId = '';
    const res = mutateLocal(
      '新增本金方案',
      (draft) => {
        const result = applyAddPlan(draft, payload);
        createdPlanId = result.createdPlanId;
        return result.summary;
      },
      { monthId: payload.monthId, field: 'planAdded' },
    );
    return { ...res, createdPlanId };
  },

  deletePlan: async (
    planId: string,
    monthId?: string,
  ): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      const qs = monthId ? `?monthId=${encodeURIComponent(monthId)}` : '';
      return requestJson<WorkbookSnapshotResponse>(
        `/api/workbook/plans/${encodeURIComponent(planId)}${qs}`,
        { method: 'DELETE' },
        { keepalive: true },
      );
    }

    return mutateLocal(
      '删除本金方案',
      (draft) => applyDeletePlan(draft, planId, monthId).summary,
      { monthId, field: 'planDeleted' },
    );
  },

  addMonth: async (
    payload: AddMonthPayload,
  ): Promise<WorkbookSnapshotResponse & { createdMonthId: string }> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse & { createdMonthId: string }>(
        '/api/workbook/months',
        { method: 'POST', body: JSON.stringify(payload) },
        { keepalive: true },
      );
    }

    let createdMonthId = '';
    const res = mutateLocal(
      '新增月份表格',
      (draft) => {
        const result = applyAddMonth(draft, payload);
        createdMonthId = result.createdMonthId;
        return result.summary;
      },
      { field: 'monthAdded' },
    );
    return { ...res, createdMonthId };
  },

  updateMonth: async (
    monthId: string,
    payload: UpdateMonthPayload,
  ): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>(
        `/api/workbook/months/${encodeURIComponent(monthId)}`,
        { method: 'PATCH', body: JSON.stringify(payload) },
        { keepalive: true },
      );
    }

    return mutateLocal(
      '更新月份配置',
      (draft) => applyUpdateMonth(draft, monthId, payload).summary,
      { monthId, field: 'monthUpdated' },
    );
  },

  deleteMonth: async (monthId: string): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>(
        `/api/workbook/months/${encodeURIComponent(monthId)}`,
        { method: 'DELETE' },
        { keepalive: true },
      );
    }

    return mutateLocal(
      '删除月份表格',
      (draft) => applyDeleteMonth(draft, monthId).summary,
      { field: 'monthDeleted' },
    );
  },

  patchSettings: async (payload: {
    brandPrefix?: string;
    monthLabel?: string;
    roundingMode?: RoundingMode;
    defaultMonthId?: string;
  }): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>(
        '/api/workbook/settings',
        { method: 'PATCH', body: JSON.stringify(payload) },
        { keepalive: true },
      );
    }

    return mutateLocal('更新全局设置', (draft) => applySettingsPatch(draft, payload).summary);
  },

  putSnapshot: async (
    workbook: WorkbookState,
    summary: string,
  ): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>('/api/workbook/snapshot', {
        method: 'PUT',
        body: JSON.stringify({ workbook, summary }),
      });
    }

    return mutateLocal(summary, (draft) => applySnapshotReplace(draft, workbook, summary).summary);
  },

  getHistory: async (): Promise<{ entries: HistoryEntry[] }> => {
    const mode = await detectStorageMode();
    if (mode === 'server') {
      return requestJson<{ entries: HistoryEntry[] }>('/api/history');
    }
    if (mode === 'github') {
      try {
        const ghHistory = await listGitHubHistory(readGitHubConfig());
        if (ghHistory.length > 0) {
          cachedGitHubHistory = ghHistory;
          return {
            entries: ghHistory.map(({ id, version, summary, createdAt }) => ({
              id,
              version,
              summary,
              createdAt,
            })),
          };
        }
      } catch {
        // fallback to local history
      }
    }
    const entries = readLocalHistory().map(({ id, version, summary, createdAt }) => ({
      id,
      version,
      summary,
      createdAt,
    }));
    return { entries };
  },

  restoreHistory: async (historyId: number): Promise<WorkbookSnapshotResponse> => {
    const mode = await detectStorageMode();
    if (mode === 'server') {
      return requestJson<WorkbookSnapshotResponse>(`/api/history/${historyId}/restore`, {
        method: 'POST',
      });
    }

    if (mode === 'github') {
      const ghEntry = cachedGitHubHistory.find((e) => e.id === historyId);
      if (ghEntry) {
        const fetched = await fetchGitHubWorkbook(readGitHubConfig(), ghEntry.commitSha);
        if (fetched.payload) {
          return mutateLocal(`回滚至云端版本 v${ghEntry.version}`, (draft) => {
            applySnapshotReplace(draft, fetched.payload!.workbook);
            return `回滚至云端版本 v${ghEntry.version}（${ghEntry.summary}）`;
          });
        }
      }
    }

    const target = readLocalHistory().find((e) => e.id === historyId);
    if (!target) throw new Error('历史快照不存在');
    return mutateLocal(`回滚至版本 v${target.version}`, (draft) => {
      applySnapshotReplace(draft, target.workbook);
      return `回滚至版本 v${target.version}（${target.summary}）`;
    });
  },

  resetWorkbook: async (): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>('/api/workbook/reset', {
        method: 'POST',
      });
    }

    const seed = createSeedWorkbook();
    return mutateLocal('恢复默认 11 月与 12 月预置数据', (draft) => {
      applySnapshotReplace(draft, seed);
      return '恢复默认 11 月与 12 月预置数据';
    });
  },
};

export function subscribeEvents(handlers: {
  onUpdate: (event: SseUpdateEvent) => void;
  onPresence: (event: SsePresenceEvent) => void;
  onStatusChange: (connected: boolean) => void;
  onReconnect?: () => void;
  getCurrentVersion?: () => number;
  onNewAppVersion?: (nextAppVersion: string) => void;
  onReimbursementUpdate?: (event: {
    version: number;
    updatedAt: string;
    clientId: string;
    summary: string;
  }) => void;
}): () => void {
  let cleanup: (() => void) | null = null;
  let cancelled = false;

  void detectConnection()
    .then((conn) => {
      if (cancelled) return;

      if (conn.mode === 'server' && conn.realtime === 'ws') {
        let ws: WebSocket | null = null;
        let pingTimer: number | null = null;
        let reconnectTimer: number | null = null;
        let backoffMs = 1000;
        let hasConnectedOnce = false;

        const clearTimers = () => {
          if (pingTimer !== null) {
            window.clearInterval(pingTimer);
            pingTimer = null;
          }
          if (reconnectTimer !== null) {
            window.clearTimeout(reconnectTimer);
            reconnectTimer = null;
          }
        };

        const connect = () => {
          if (cancelled) return;
          const wsUrl = buildWebSocketUrl(conn.apiBase);
          ws = new WebSocket(wsUrl);

          ws.onopen = () => {
            if (cancelled) return;
            const isReconnect = hasConnectedOnce;
            hasConnectedOnce = true;
            backoffMs = 1000;
            handlers.onStatusChange(true);
            if (isReconnect) {
              handlers.onReconnect?.();
            }
            pingTimer = window.setInterval(() => {
              if (ws && ws.readyState === WebSocket.OPEN) {
                try {
                  ws.send('ping');
                } catch {
                  // ignore
                }
              }
            }, 25000);
          };

          ws.onmessage = (evt) => {
            if (typeof evt.data !== 'string' || evt.data === 'pong') return;
            try {
              const parsed = JSON.parse(evt.data) as SsePresenceEvent | SseUpdateEvent;
              if (parsed.type === 'presence') {
                handlers.onPresence(parsed);
              } else if (parsed.type === 'workbook_updated') {
                handlers.onUpdate({
                  ...parsed,
                  workbook: normalizeWorkbook(parsed.workbook),
                });
              }
            } catch {
              // ignore malformed frames
            }
          };

          ws.onerror = () => {
            handlers.onStatusChange(false);
          };

          ws.onclose = () => {
            clearTimers();
            if (cancelled) return;
            handlers.onStatusChange(false);
            reconnectTimer = window.setTimeout(() => {
              backoffMs = Math.min(15000, Math.round(backoffMs * 1.7));
              connect();
            }, backoffMs);
          };
        };

        connect();
        cleanup = () => {
          clearTimers();
          if (ws) {
            ws.onclose = null;
            ws.onerror = null;
            ws.close();
            ws = null;
          }
        };
        return;
      }

      if (conn.mode === 'server') {
        const esUrl = buildApiUrl('/api/events', conn.apiBase);
        const es = new EventSource(esUrl);
        let hasOpenedOnce = false;
        es.onopen = () => {
          handlers.onStatusChange(true);
          if (hasOpenedOnce) {
            handlers.onReconnect?.();
          }
          hasOpenedOnce = true;
        };
        es.onerror = () => handlers.onStatusChange(false);
        es.addEventListener('presence', (evt) => {
          try {
            handlers.onPresence(JSON.parse((evt as MessageEvent).data) as SsePresenceEvent);
          } catch {
            // ignore
          }
        });
        es.addEventListener('workbook_updated', (evt) => {
          try {
            const parsed = JSON.parse((evt as MessageEvent).data) as SseUpdateEvent;
            handlers.onUpdate({
              ...parsed,
              workbook: normalizeWorkbook(parsed.workbook),
            });
          } catch {
            // ignore
          }
        });
        es.addEventListener('reimbursement_updated', (evt) => {
          try {
            const parsed = JSON.parse((evt as MessageEvent).data) as {
              version: number;
              updatedAt: string;
              clientId: string;
              summary: string;
            };
            handlers.onReimbursementUpdate?.(parsed);
          } catch {
            // ignore
          }
        });

        // Lightweight periodic version check while tab is visible so stalled mobile/proxy SSE streams still stay in sync
        const reconcileTimer = window.setInterval(() => {
          if (cancelled || document.visibilityState !== 'visible') return;
          void probeBackendHealth(conn.apiBase).then((res) => {
            if (cancelled || !res.ok || !res.info) return;
            handlers.onPresence({
              type: 'presence',
              onlineCount: res.info.onlineCount,
            });
            if (res.info.appVersion && res.info.appVersion !== CURRENT_APP_VERSION) {
              handlers.onNewAppVersion?.(res.info.appVersion);
            }
            const currentVersion = handlers.getCurrentVersion?.();
            if (
              typeof currentVersion === 'number' &&
              currentVersion > 0 &&
              res.info.version !== currentVersion
            ) {
              handlers.onReconnect?.();
            }
          });
        }, SERVER_RECONCILE_INTERVAL_MS);

        cleanup = () => {
          window.clearInterval(reconcileTimer);
          es.close();
        };
        return;
      }

      // GitHub direct sync & Local browser fallback
      handlers.onStatusChange(true);
      handlers.onPresence({ type: 'presence', onlineCount: 1 });
      let ch: BroadcastChannel | null = null;
      if (typeof BroadcastChannel !== 'undefined') {
        ch = new BroadcastChannel('yield-sheet-online');
        ch.onmessage = (evt) => {
          const data = evt.data as SseUpdateEvent;
          if (data?.type === 'workbook_updated') {
            handlers.onUpdate({
              ...data,
              workbook: normalizeWorkbook(data.workbook),
            });
          }
        };
      }

      let pollTimer: number | null = null;
      if (conn.mode === 'github') {
        pollTimer = window.setInterval(() => {
          if (document.visibilityState !== 'visible') return;
          if (hasPendingGitHubSync() || isLocalDirty()) return;
          const cfg = readGitHubConfig();
          // Poll automatically every 35s when authenticated (5,000 req/hr quota)
          if (!cfg.token.trim()) return;
          void fetchGitHubWorkbook(cfg)
            .then((remote) => {
              if (!remote.payload || cancelled) return;
              const local = readLocalStateRaw();
              if (!local || remote.payload.version > local.version) {
                lastGitHubSha = remote.sha;
                writeLocalState(
                  {
                    version: remote.payload.version,
                    updatedAt: remote.payload.updatedAt,
                    workbook: remote.payload.workbook,
                  },
                  '从 GitHub 云端同步最新数据',
                  false,
                );
                handlers.onUpdate({
                  type: 'workbook_updated',
                  version: remote.payload.version,
                  updatedAt: remote.payload.updatedAt,
                  summary: remote.payload.summary || 'GitHub 云端新版本',
                  clientId: 'github-remote',
                  workbook: remote.payload.workbook,
                });
              }
            })
            .catch(() => {
              // ignore background poll errors
            });
        }, 35000);
      }

      cleanup = () => {
        ch?.close();
        if (pollTimer !== null) window.clearInterval(pollTimer);
      };
    })
    .catch(() => {
      if (!cancelled) {
        handlers.onStatusChange(false);
      }
    });

  return () => {
    cancelled = true;
    cleanup?.();
  };
}
