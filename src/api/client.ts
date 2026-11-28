import type {
  HistoryEntry,
  RoundingMode,
  RowType,
  SsePresenceEvent,
  SseUpdateEvent,
  TierId,
  WorkbookSnapshotResponse,
  WorkbookState,
} from '../../shared/types.ts';

export const CLIENT_ID = `client-${Math.random().toString(36).slice(2, 10)}`;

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
  getWorkbook: () => requestJson<WorkbookSnapshotResponse>('/api/workbook'),

  patchMarketRow: (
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
  ) =>
    requestJson<WorkbookSnapshotResponse>(
      `/api/workbook/market/${encodeURIComponent(rowId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),

  addRow: (payload: { dateLabel?: string; rowType?: RowType }) =>
    requestJson<WorkbookSnapshotResponse & { createdRowId: string }>(
      '/api/workbook/rows',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  deleteRow: (rowId: string) =>
    requestJson<WorkbookSnapshotResponse>(
      `/api/workbook/rows/${encodeURIComponent(rowId)}`,
      { method: 'DELETE' },
    ),

  patchPlan: (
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
  ) =>
    requestJson<WorkbookSnapshotResponse>(
      `/api/workbook/plan/${encodeURIComponent(planId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),

  addPlan: (payload: {
    name?: string;
    basePrincipal: number;
    autoLeverage2x?: boolean;
    promoterReward?: number;
    partnerReward?: number;
  }) =>
    requestJson<WorkbookSnapshotResponse & { createdPlanId: string }>(
      '/api/workbook/plans',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  deletePlan: (planId: string) =>
    requestJson<WorkbookSnapshotResponse>(
      `/api/workbook/plans/${encodeURIComponent(planId)}`,
      { method: 'DELETE' },
    ),

  patchSettings: (payload: {
    brandPrefix?: string;
    monthLabel?: string;
    roundingMode?: RoundingMode;
  }) =>
    requestJson<WorkbookSnapshotResponse>('/api/workbook/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  putSnapshot: (workbook: WorkbookState, summary: string) =>
    requestJson<WorkbookSnapshotResponse>('/api/workbook/snapshot', {
      method: 'PUT',
      body: JSON.stringify({ workbook, summary }),
    }),

  getHistory: () => requestJson<{ entries: HistoryEntry[] }>('/api/history'),

  restoreHistory: (historyId: number) =>
    requestJson<WorkbookSnapshotResponse>(`/api/history/${historyId}/restore`, {
      method: 'POST',
    }),

  resetWorkbook: () =>
    requestJson<WorkbookSnapshotResponse>('/api/workbook/reset', {
      method: 'POST',
    }),
};

export function subscribeEvents(handlers: {
  onUpdate: (event: SseUpdateEvent) => void;
  onPresence: (event: SsePresenceEvent) => void;
  onStatusChange: (connected: boolean) => void;
}): () => void {
  const es = new EventSource('/api/events');

  es.onopen = () => {
    handlers.onStatusChange(true);
  };

  es.onerror = () => {
    handlers.onStatusChange(false);
  };

  es.addEventListener('presence', (evt) => {
    try {
      const parsed = JSON.parse((evt as MessageEvent).data) as SsePresenceEvent;
      handlers.onPresence(parsed);
    } catch {
      // ignore malformed event
    }
  });

  es.addEventListener('workbook_updated', (evt) => {
    try {
      const parsed = JSON.parse((evt as MessageEvent).data) as SseUpdateEvent;
      handlers.onUpdate(parsed);
    } catch {
      // ignore malformed event
    }
  });

  return () => {
    es.close();
  };
}
