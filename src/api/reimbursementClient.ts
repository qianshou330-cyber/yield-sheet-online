import {
  createEmptyReimbursementState,
  deleteReimbursementBatch,
  mergeReimbursementImport,
  normalizeReimbursementState,
  updateEntryCategory,
  updateMemberAlias,
} from '../../shared/reimbursement.ts';
import type {
  ParsedReimbursementImportPayload,
  ReimbursementCategoryId,
  ReimbursementImportMode,
  ReimbursementSnapshotResponse,
  ReimbursementState,
} from '../../shared/reimbursementTypes.ts';
import { CLIENT_ID, type StorageConnectionInfo } from './client.ts';

const LOCAL_REIMBURSEMENT_KEY = 'yield_sheet_reimbursement_state_v1';

export interface ReimbursementImportResponse extends ReimbursementSnapshotResponse {
  entriesAdded: number;
  duplicatesSkipped: number;
  batchId: string;
}

function buildUrl(path: string, apiBase: string): string {
  const cleanBase = apiBase.replace(/\/+$/, '');
  return cleanBase ? `${cleanBase}${path}` : path;
}

function readLocalReimbursement(): ReimbursementSnapshotResponse {
  try {
    const raw = localStorage.getItem(LOCAL_REIMBURSEMENT_KEY);
    if (!raw) {
      return {
        version: 0,
        updatedAt: '',
        state: createEmptyReimbursementState(),
      };
    }
    const parsed = JSON.parse(raw) as Partial<ReimbursementSnapshotResponse>;
    return {
      version: Number(parsed.version) || 0,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      state: normalizeReimbursementState(parsed.state),
    };
  } catch {
    return {
      version: 0,
      updatedAt: '',
      state: createEmptyReimbursementState(),
    };
  }
}

function writeLocalReimbursement(
  mutator: (current: ReimbursementState) => ReimbursementState,
): ReimbursementSnapshotResponse {
  const prev = readLocalReimbursement();
  const next: ReimbursementSnapshotResponse = {
    version: prev.version + 1,
    updatedAt: new Date().toISOString(),
    state: normalizeReimbursementState(mutator(structuredClone(prev.state))),
  };
  try {
    localStorage.setItem(LOCAL_REIMBURSEMENT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

async function serverRequest<T>(
  path: string,
  apiBase: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Client-Id', CLIENT_ID);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(buildUrl(path, apiBase), {
    ...init,
    headers,
    cache: 'no-store',
  });
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err?.error) msg = err.error;
    } catch {
      // ignore non-json error
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const reimbursementApi = {
  getSnapshot: async (
    conn: StorageConnectionInfo,
  ): Promise<ReimbursementSnapshotResponse> => {
    if (conn.mode === 'server') {
      const snap = await serverRequest<ReimbursementSnapshotResponse>(
        '/api/reimbursements',
        conn.apiBase,
      );
      return {
        ...snap,
        state: normalizeReimbursementState(snap.state),
      };
    }
    return readLocalReimbursement();
  },

  importPayload: async (
    conn: StorageConnectionInfo,
    payload: ParsedReimbursementImportPayload,
    mode: ReimbursementImportMode,
  ): Promise<ReimbursementImportResponse> => {
    if (conn.mode === 'server') {
      const res = await serverRequest<ReimbursementImportResponse>(
        '/api/reimbursements/import',
        conn.apiBase,
        {
          method: 'POST',
          body: JSON.stringify({ payload, mode }),
        },
      );
      return {
        ...res,
        state: normalizeReimbursementState(res.state),
      };
    }

    let entriesAdded = 0;
    let duplicatesSkipped = 0;
    let batchId = '';
    const updated = writeLocalReimbursement((cur) => {
      const merged = mergeReimbursementImport(cur, payload, mode);
      entriesAdded = merged.entriesAdded;
      duplicatesSkipped = merged.duplicatesSkipped;
      batchId = merged.batchId;
      return merged.nextState;
    });
    return {
      ...updated,
      entriesAdded,
      duplicatesSkipped,
      batchId,
    };
  },

  setAlias: async (
    conn: StorageConnectionInfo,
    username: string,
    alias: string,
  ): Promise<ReimbursementSnapshotResponse> => {
    if (conn.mode === 'server') {
      const res = await serverRequest<ReimbursementSnapshotResponse>(
        '/api/reimbursements/alias',
        conn.apiBase,
        {
          method: 'PATCH',
          body: JSON.stringify({ username, alias }),
        },
      );
      return { ...res, state: normalizeReimbursementState(res.state) };
    }
    return writeLocalReimbursement((cur) => updateMemberAlias(cur, username, alias));
  },

  updateEntryCategory: async (
    conn: StorageConnectionInfo,
    entryId: string,
    category: ReimbursementCategoryId,
  ): Promise<ReimbursementSnapshotResponse> => {
    if (conn.mode === 'server') {
      const res = await serverRequest<ReimbursementSnapshotResponse>(
        `/api/reimbursements/entry/${encodeURIComponent(entryId)}`,
        conn.apiBase,
        {
          method: 'PATCH',
          body: JSON.stringify({ category }),
        },
      );
      return { ...res, state: normalizeReimbursementState(res.state) };
    }
    return writeLocalReimbursement((cur) => updateEntryCategory(cur, entryId, category));
  },

  deleteBatch: async (
    conn: StorageConnectionInfo,
    batchId: string,
  ): Promise<ReimbursementSnapshotResponse> => {
    if (conn.mode === 'server') {
      const res = await serverRequest<ReimbursementSnapshotResponse>(
        `/api/reimbursements/batch/${encodeURIComponent(batchId)}`,
        conn.apiBase,
        {
          method: 'DELETE',
        },
      );
      return { ...res, state: normalizeReimbursementState(res.state) };
    }
    return writeLocalReimbursement((cur) => deleteReimbursementBatch(cur, batchId));
  },

  clearAll: async (
    conn: StorageConnectionInfo,
    keepAliases = true,
  ): Promise<ReimbursementSnapshotResponse> => {
    if (conn.mode === 'server') {
      const res = await serverRequest<ReimbursementSnapshotResponse>(
        '/api/reimbursements/clear',
        conn.apiBase,
        {
          method: 'POST',
          body: JSON.stringify({ keepAliases }),
        },
      );
      return { ...res, state: normalizeReimbursementState(res.state) };
    }
    return writeLocalReimbursement((cur) => ({
      ...createEmptyReimbursementState(),
      aliases: keepAliases ? { ...cur.aliases } : {},
    }));
  },
};
