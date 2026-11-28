import { createSeedWorkbook } from '../../shared/seedData.ts';
import {
  TIER_METAS,
  type DailyMarketRow,
  type HistoryEntry,
  type PrincipalPlan,
  type RoundingMode,
  type RowType,
  type SsePresenceEvent,
  type SseUpdateEvent,
  type TierId,
  type WorkbookSnapshotResponse,
  type WorkbookState,
} from '../../shared/types.ts';

export const CLIENT_ID = `client-${Math.random().toString(36).slice(2, 10)}`;
export type StorageMode = 'server' | 'local';

const LOCAL_STATE_KEY = 'yield_sheet_online_state_v1';
const LOCAL_HISTORY_KEY = 'yield_sheet_online_history_v1';
const MAX_LOCAL_HISTORY = 50;

interface LocalStoredState {
  version: number;
  updatedAt: string;
  workbook: WorkbookState;
}

interface LocalHistoryRecord extends HistoryEntry {
  workbook: WorkbookState;
}

let detectedMode: StorageMode | null = null;
let modeDetectPromise: Promise<StorageMode> | null = null;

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

async function decodeShareHash(hash: string): Promise<WorkbookState | null> {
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
    if (parsed && Array.isArray(parsed.marketRows) && Array.isArray(parsed.plans)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function detectStorageMode(): Promise<StorageMode> {
  if (detectedMode) return detectedMode;
  if (!modeDetectPromise) {
    modeDetectPromise = (async () => {
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 1800);
        const res = await fetch('/api/health', {
          cache: 'no-store',
          signal: controller.signal,
        });
        window.clearTimeout(timer);
        if (res.ok) {
          const ct = res.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            const data = (await res.json()) as { ok?: boolean };
            if (data.ok === true) {
              detectedMode = 'server';
              return 'server';
            }
          }
        }
      } catch {
        // Static host fallback
      }
      detectedMode = 'local';
      return 'local';
    })();
  }
  return modeDetectPromise;
}

function readLocalState(): LocalStoredState {
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalStoredState;
      if (parsed?.workbook?.marketRows && parsed?.workbook?.plans) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  const initial: LocalStoredState = {
    version: 1,
    updatedAt: new Date().toISOString(),
    workbook: createSeedWorkbook(),
  };
  writeLocalState(initial, '初始化 11 月 6 套预置收益表');
  return initial;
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

function writeLocalState(state: LocalStoredState, summary: string): void {
  try {
    localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
    const history = readLocalHistory();
    const nextId = (history[0]?.id ?? 0) + 1;
    const nextEntries: LocalHistoryRecord[] = [
      {
        id: nextId,
        version: state.version,
        summary,
        createdAt: state.updatedAt,
        workbook: state.workbook,
      },
      ...history,
    ].slice(0, MAX_LOCAL_HISTORY);
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(nextEntries));
  } catch {
    // ignore quota errors
  }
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

function mutateLocal(
  defaultSummary: string,
  mutator: (draft: WorkbookState) => string | void,
  meta?: { rowId?: string; planId?: string; tierId?: TierId; field?: string },
): WorkbookSnapshotResponse {
  const current = readLocalState();
  const draft = structuredClone(current.workbook);
  const ret = mutator(draft);
  const summary = typeof ret === 'string' && ret.trim() ? ret.trim() : defaultSummary;
  const next: LocalStoredState = {
    version: current.version + 1,
    updatedAt: new Date().toISOString(),
    workbook: draft,
  };
  writeLocalState(next, summary);

  broadcastLocalTabUpdate({
    type: 'workbook_updated',
    version: next.version,
    updatedAt: next.updatedAt,
    summary,
    clientId: CLIENT_ID,
    changedRowId: meta?.rowId,
    changedPlanId: meta?.planId,
    changedTierId: meta?.tierId,
    changedField: meta?.field,
    workbook: next.workbook,
  });

  return {
    version: next.version,
    updatedAt: next.updatedAt,
    onlineCount: 1,
    workbook: next.workbook,
  };
}

function inferNextDateLabel(rows: DailyMarketRow[]): string {
  if (rows.length === 0) return '11月1日';
  const last = rows[rows.length - 1].dateLabel;
  const match = last.match(/^(\d+)月(\d+)日$/);
  if (match) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    if (day < 31) return `${month}月${day + 1}日`;
    return `${month === 12 ? 1 : month + 1}月1日`;
  }
  return `第${rows.length + 1}天`;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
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

export const api = {
  getWorkbook: async (): Promise<WorkbookSnapshotResponse & { mode: StorageMode }> => {
    const mode = await detectStorageMode();
    if (mode === 'server') {
      const snap = await requestJson<WorkbookSnapshotResponse>('/api/workbook');
      return { ...snap, mode: 'server' };
    }

    // Check if URL contains a shared workbook payload
    const shared = await decodeShareHash(window.location.hash);
    if (shared) {
      const next: LocalStoredState = {
        version: readLocalState().version + 1,
        updatedAt: new Date().toISOString(),
        workbook: shared,
      };
      writeLocalState(next, '从分享链接导入数据');
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      return { ...next, onlineCount: 1, mode: 'local' };
    }

    const local = readLocalState();
    return { ...local, onlineCount: 1, mode: 'local' };
  },

  patchMarketRow: async (
    rowId: string,
    payload: {
      dateLabel?: string;
      rowType?: RowType;
      sessionIndex?: number;
      asset?: string;
      rate?: number | null;
      isLossComp?: boolean;
      weekendBonusRate?: number | null;
      weekendBonusLossComp?: boolean;
      weekendFinanceRate?: number | null;
    },
  ): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>(
        `/api/workbook/market/${encodeURIComponent(rowId)}`,
        { method: 'PATCH', body: JSON.stringify(payload) },
      );
    }

    return mutateLocal(
      '更新每日行情',
      (draft) => {
        const row = draft.marketRows.find((r) => r.id === rowId);
        if (!row) throw new Error('未找到该日期行');
        const parts: string[] = [];
        if (typeof payload.dateLabel === 'string') {
          row.dateLabel = payload.dateLabel.trim() || row.dateLabel;
          parts.push(`日期 → ${row.dateLabel}`);
        }
        if (payload.rowType === 'trading' || payload.rowType === 'weekend') {
          row.rowType = payload.rowType;
          if (row.rowType === 'weekend' && row.weekendFinanceRate === null) {
            row.weekendFinanceRate = 0.3;
          }
          parts.push(row.rowType === 'weekend' ? '切换周末理财日' : '切换交易日');
        }
        if (typeof payload.sessionIndex === 'number') {
          const target = row.sessions[payload.sessionIndex];
          if (typeof payload.asset === 'string') {
            target.asset = payload.asset.trim();
            parts.push(`第${payload.sessionIndex + 1}期品种 → ${target.asset || '空'}`);
          }
          if ('rate' in payload) {
            target.rate = payload.rate ?? null;
            parts.push(
              `第${payload.sessionIndex + 1}期涨幅 → ${target.rate === null ? '空' : `${target.rate}%`}`,
            );
          }
          if (typeof payload.isLossComp === 'boolean') {
            target.isLossComp = payload.isLossComp;
          }
        }
        if ('weekendBonusRate' in payload) {
          row.weekendBonusRate = payload.weekendBonusRate ?? null;
          parts.push(`周末增值利率 → ${row.weekendBonusRate ?? '空'}%`);
        }
        if (typeof payload.weekendBonusLossComp === 'boolean') {
          row.weekendBonusLossComp = payload.weekendBonusLossComp;
        }
        if ('weekendFinanceRate' in payload) {
          row.weekendFinanceRate = payload.weekendFinanceRate ?? null;
          parts.push(`周末理财利率 → ${row.weekendFinanceRate ?? '空'}%`);
        }
        return `${row.dateLabel} ${parts.join('，') || '更新行情'}`;
      },
      { rowId, field: 'market' },
    );
  },

  addRow: async (payload: {
    dateLabel?: string;
    rowType?: RowType;
  }): Promise<WorkbookSnapshotResponse & { createdRowId: string }> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse & { createdRowId: string }>(
        '/api/workbook/rows',
        { method: 'POST', body: JSON.stringify(payload) },
      );
    }

    let createdRowId = '';
    const res = mutateLocal('新增日期行', (draft) => {
      const rowType: RowType = payload.rowType === 'weekend' ? 'weekend' : 'trading';
      const dateLabel = payload.dateLabel?.trim() || inferNextDateLabel(draft.marketRows);
      createdRowId = `row-${Date.now()}-${draft.marketRows.length + 1}`;
      draft.marketRows.push({
        id: createdRowId,
        dateLabel,
        rowType,
        sessions: [
          { asset: '', rate: null, isLossComp: false },
          { asset: '', rate: null, isLossComp: false },
          { asset: '', rate: null, isLossComp: false },
          { asset: '', rate: null, isLossComp: false },
        ],
        weekendBonusRate: null,
        weekendBonusLossComp: false,
        weekendFinanceRate: rowType === 'weekend' ? 0.3 : null,
      });
      return `新增日期行 ${dateLabel}`;
    });
    return { ...res, createdRowId };
  },

  deleteRow: async (rowId: string): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>(
        `/api/workbook/rows/${encodeURIComponent(rowId)}`,
        { method: 'DELETE' },
      );
    }

    return mutateLocal('删除日期行', (draft) => {
      if (draft.marketRows.length <= 1) throw new Error('至少保留一行日期记录');
      const idx = draft.marketRows.findIndex((r) => r.id === rowId);
      if (idx === -1) throw new Error('未找到该行');
      const removed = draft.marketRows[idx].dateLabel;
      draft.marketRows.splice(idx, 1);
      for (const plan of draft.plans) {
        for (const tierKey of Object.keys(plan.tiers) as TierId[]) {
          delete plan.tiers[tierKey].rowNotes[rowId];
        }
      }
      return `删除日期行 ${removed}`;
    });
  },

  patchPlan: async (
    planId: string,
    payload: {
      name?: string;
      basePrincipal?: number;
      tierId?: TierId;
      titleOverride?: string;
      rowId?: string;
      openingAdjustment?: number;
      closingAdjustment?: number;
      remark?: string;
    },
  ): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>(
        `/api/workbook/plan/${encodeURIComponent(planId)}`,
        { method: 'PATCH', body: JSON.stringify(payload) },
      );
    }

    return mutateLocal(
      '更新本金方案',
      (draft) => {
        const plan = draft.plans.find((p) => p.id === planId);
        if (!plan) throw new Error('未找到方案');
        let summary = `更新 ${plan.name}`;
        if (payload.name?.trim()) {
          plan.name = payload.name.trim();
          summary = `修改方案名称 → ${plan.name}`;
        }
        if (typeof payload.basePrincipal === 'number') {
          plan.basePrincipal = Math.round(payload.basePrincipal * 100) / 100;
          summary = `修改 ${plan.name} 初始本金 → ${plan.basePrincipal}`;
        }
        if (payload.tierId) {
          const tierCfg = plan.tiers[payload.tierId];
          if ('titleOverride' in payload) {
            tierCfg.titleOverride = payload.titleOverride?.trim() ?? '';
            summary = `修改 ${plan.name}【${TIER_METAS[payload.tierId].label}】标题`;
          }
          if (payload.rowId) {
            const nextNote = { ...(tierCfg.rowNotes[payload.rowId] ?? {}) };
            if ('openingAdjustment' in payload) {
              const v = payload.openingAdjustment ?? 0;
              nextNote.openingAdjustment = v === 0 ? undefined : Math.round(v * 100) / 100;
            }
            if ('closingAdjustment' in payload) {
              const v = payload.closingAdjustment ?? 0;
              nextNote.closingAdjustment = v === 0 ? undefined : Math.round(v * 100) / 100;
            }
            if ('remark' in payload) {
              nextNote.remark = payload.remark?.trim() || undefined;
            }
            if (
              nextNote.openingAdjustment === undefined &&
              nextNote.closingAdjustment === undefined &&
              nextNote.remark === undefined
            ) {
              delete tierCfg.rowNotes[payload.rowId];
            } else {
              tierCfg.rowNotes[payload.rowId] = nextNote;
            }
            summary = `更新 ${plan.name}【${TIER_METAS[payload.tierId].label}】备注/资金变动`;
          }
        }
        return summary;
      },
      { planId, tierId: payload.tierId, rowId: payload.rowId },
    );
  },

  addPlan: async (payload: {
    name?: string;
    basePrincipal: number;
    autoLeverage2x?: boolean;
    promoterReward?: number;
    partnerReward?: number;
  }): Promise<WorkbookSnapshotResponse & { createdPlanId: string }> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse & { createdPlanId: string }>(
        '/api/workbook/plans',
        { method: 'POST', body: JSON.stringify(payload) },
      );
    }

    const createdPlanId = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const res = mutateLocal('新增本金方案', (draft) => {
      const base = Math.round(payload.basePrincipal * 100) / 100;
      const leverage = payload.autoLeverage2x !== false ? Math.round(base * 2 * 100) / 100 : 0;
      const name = payload.name?.trim() || `${base.toLocaleString('en-US')} 本金方案`;
      const firstRowId = draft.marketRows[0]?.id;
      const sixthRowId = draft.marketRows[5]?.id;

      const makeNotes = (reward: number, rewardLabel: string) => {
        const notes: PrincipalPlan['tiers']['regular']['rowNotes'] = {};
        if (firstRowId && (leverage > 0 || reward > 0)) {
          const parts: string[] = [];
          if (leverage > 0) parts.push(`增配金额${leverage}`);
          if (reward > 0) parts.push(`${rewardLabel}${reward}`);
          notes[firstRowId] = {
            openingAdjustment: Math.round((leverage + reward) * 100) / 100,
            remark: parts.join('+'),
          };
        }
        if (sixthRowId && leverage > 0) {
          notes[sixthRowId] = {
            closingAdjustment: -leverage,
            remark: `收回增配金额${leverage}`,
          };
        }
        return notes;
      };

      draft.plans.push({
        id: createdPlanId,
        name,
        basePrincipal: base,
        tiers: {
          regular: { rowNotes: makeNotes(0, '') },
          promoter: { rowNotes: makeNotes(payload.promoterReward ?? 0, '推荐奖励') },
          partner: {
            rowNotes: makeNotes(payload.partnerReward ?? 0, '当月分享5人推荐奖励共'),
          },
        },
      });
      return `新增本金方案 ${name}`;
    });
    return { ...res, createdPlanId };
  },

  deletePlan: async (planId: string): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>(
        `/api/workbook/plans/${encodeURIComponent(planId)}`,
        { method: 'DELETE' },
      );
    }

    return mutateLocal('删除本金方案', (draft) => {
      if (draft.plans.length <= 1) throw new Error('至少保留一个本金方案');
      const idx = draft.plans.findIndex((p) => p.id === planId);
      if (idx === -1) throw new Error('未找到方案');
      const name = draft.plans[idx].name;
      draft.plans.splice(idx, 1);
      return `删除本金方案 ${name}`;
    });
  },

  patchSettings: async (payload: {
    brandPrefix?: string;
    monthLabel?: string;
    roundingMode?: RoundingMode;
  }): Promise<WorkbookSnapshotResponse> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>('/api/workbook/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    }

    return mutateLocal('更新全局设置', (draft) => {
      if (payload.brandPrefix?.trim()) draft.brandPrefix = payload.brandPrefix.trim();
      if (payload.monthLabel?.trim()) draft.monthLabel = payload.monthLabel.trim();
      if (payload.roundingMode) draft.roundingMode = payload.roundingMode;
      return '更新全局计算设置';
    });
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

    return mutateLocal(summary, (draft) => {
      draft.brandPrefix = workbook.brandPrefix;
      draft.monthLabel = workbook.monthLabel;
      draft.roundingMode = workbook.roundingMode;
      draft.marketRows = workbook.marketRows;
      draft.plans = workbook.plans;
      return summary;
    });
  },

  getHistory: async (): Promise<{ entries: HistoryEntry[] }> => {
    if ((await detectStorageMode()) === 'server') {
      return requestJson<{ entries: HistoryEntry[] }>('/api/history');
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
    if ((await detectStorageMode()) === 'server') {
      return requestJson<WorkbookSnapshotResponse>(`/api/history/${historyId}/restore`, {
        method: 'POST',
      });
    }

    const target = readLocalHistory().find((e) => e.id === historyId);
    if (!target) throw new Error('历史快照不存在');
    return mutateLocal(`回滚至版本 v${target.version}`, (draft) => {
      draft.brandPrefix = target.workbook.brandPrefix;
      draft.monthLabel = target.workbook.monthLabel;
      draft.roundingMode = target.workbook.roundingMode;
      draft.marketRows = structuredClone(target.workbook.marketRows);
      draft.plans = structuredClone(target.workbook.plans);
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
    return mutateLocal('恢复默认 11 月 6 套预置数据', (draft) => {
      draft.brandPrefix = seed.brandPrefix;
      draft.monthLabel = seed.monthLabel;
      draft.roundingMode = seed.roundingMode;
      draft.marketRows = seed.marketRows;
      draft.plans = seed.plans;
      return '恢复默认 11 月 6 套预置数据';
    });
  },
};

export function subscribeEvents(handlers: {
  onUpdate: (event: SseUpdateEvent) => void;
  onPresence: (event: SsePresenceEvent) => void;
  onStatusChange: (connected: boolean) => void;
}): () => void {
  let cleanup: (() => void) | null = null;
  let cancelled = false;

  void detectStorageMode().then((mode) => {
    if (cancelled) return;
    if (mode === 'server') {
      const es = new EventSource('/api/events');
      es.onopen = () => handlers.onStatusChange(true);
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
          handlers.onUpdate(JSON.parse((evt as MessageEvent).data) as SseUpdateEvent);
        } catch {
          // ignore
        }
      });
      cleanup = () => es.close();
    } else {
      handlers.onStatusChange(true);
      handlers.onPresence({ type: 'presence', onlineCount: 1 });
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel('yield-sheet-online');
        ch.onmessage = (evt) => {
          const data = evt.data as SseUpdateEvent;
          if (data?.type === 'workbook_updated') {
            handlers.onUpdate(data);
          }
        };
        cleanup = () => ch.close();
      }
    }
  });

  return () => {
    cancelled = true;
    cleanup?.();
  };
}
