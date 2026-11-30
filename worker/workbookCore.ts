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
} from '../shared/mutations.ts';
import { createSeedWorkbook, normalizeWorkbook } from '../shared/seedData.ts';
import type {
  HistoryEntry,
  RoundingMode,
  RowType,
  SseUpdateEvent,
  WorkbookState,
} from '../shared/types.ts';

const MAX_HISTORY_ENTRIES = 50;

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Client-Id',
};

export interface SqlStorageAdapter {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
  transactionSync<T>(fn: () => T): T;
}

export interface StoredSnapshot {
  version: number;
  updatedAt: string;
  workbook: WorkbookState;
}

export interface CoreRuntimeHooks {
  getOnlineCount: () => number;
  broadcastUpdate: (event: SseUpdateEvent) => void;
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  const text = (await request.text()).trim();
  if (!text) return {};
  if (text.length > 2 * 1024 * 1024) {
    throw new Error('Request payload too large');
  }
  const parsed = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Expected JSON object body');
  }
  return parsed as Record<string, unknown>;
}

export class WorkerWorkbookCore {
  private readonly sql: SqlStorageAdapter;

  constructor(sql: SqlStorageAdapter) {
    this.sql = sql;
    this.ensureSchema();
  }

  private ensureSchema(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS workbook_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        version INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS workbook_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        version INTEGER NOT NULL,
        summary TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);

    const rows = this.sql.exec('SELECT version FROM workbook_state WHERE id = 1').toArray();
    if (rows.length === 0) {
      const seed = createSeedWorkbook();
      const now = new Date().toISOString();
      const json = JSON.stringify(seed);
      this.sql.transactionSync(() => {
        this.sql.exec(
          'INSERT INTO workbook_state (id, version, payload_json, updated_at) VALUES (1, 1, ?, ?)',
          json,
          now,
        );
        this.sql.exec(
          'INSERT INTO workbook_history (version, summary, payload_json, created_at) VALUES (1, ?, ?, ?)',
          '初始化 11 月与 12 月收益表',
          json,
          now,
        );
      });
    }
  }

  getSnapshot(): StoredSnapshot {
    const rows = this.sql
      .exec('SELECT version, payload_json, updated_at FROM workbook_state WHERE id = 1')
      .toArray();
    if (rows.length === 0) {
      this.ensureSchema();
      return this.getSnapshot();
    }
    const row = rows[0] as { version: number; payload_json: string; updated_at: string };
    return {
      version: Number(row.version),
      updatedAt: String(row.updated_at),
      workbook: normalizeWorkbook(JSON.parse(String(row.payload_json)) as WorkbookState),
    };
  }

  mutate(
    defaultSummary: string,
    mutator: (draft: WorkbookState) => string | void,
  ): StoredSnapshot & { summary: string } {
    return this.sql.transactionSync(() => {
      const current = this.getSnapshot();
      const draft = structuredClone(current.workbook);
      const returnedSummary = mutator(draft);
      const summary =
        typeof returnedSummary === 'string' && returnedSummary.trim()
          ? returnedSummary.trim()
          : defaultSummary;

      const nextVersion = current.version + 1;
      const now = new Date().toISOString();
      const normalized = normalizeWorkbook(draft);
      const json = JSON.stringify(normalized);

      this.sql.exec(
        'UPDATE workbook_state SET version = ?, payload_json = ?, updated_at = ? WHERE id = 1',
        nextVersion,
        json,
        now,
      );
      this.sql.exec(
        'INSERT INTO workbook_history (version, summary, payload_json, created_at) VALUES (?, ?, ?, ?)',
        nextVersion,
        summary,
        json,
        now,
      );
      this.sql.exec(
        `DELETE FROM workbook_history WHERE id NOT IN (
          SELECT id FROM workbook_history ORDER BY id DESC LIMIT ?
        )`,
        MAX_HISTORY_ENTRIES,
      );

      return {
        version: nextVersion,
        updatedAt: now,
        workbook: normalized,
        summary,
      };
    });
  }

  listHistory(): HistoryEntry[] {
    const rows = this.sql
      .exec(
        'SELECT id, version, summary, created_at FROM workbook_history ORDER BY id DESC LIMIT ?',
        MAX_HISTORY_ENTRIES,
      )
      .toArray();
    return rows.map((r) => ({
      id: Number(r.id),
      version: Number(r.version),
      summary: String(r.summary),
      createdAt: String(r.created_at),
    }));
  }

  restoreHistory(historyId: number): (StoredSnapshot & { summary: string }) | null {
    const rows = this.sql
      .exec('SELECT version, summary, payload_json FROM workbook_history WHERE id = ?', historyId)
      .toArray();
    if (rows.length === 0) return null;

    const target = rows[0] as { version: number; summary: string; payload_json: string };
    const restoredWorkbook = normalizeWorkbook(
      JSON.parse(String(target.payload_json)) as WorkbookState,
    );

    return this.mutate(`回滚至版本 v${target.version}（${target.summary}）`, (draft) => {
      applySnapshotReplace(draft, restoredWorkbook);
    });
  }

  resetToSeed(): StoredSnapshot & { summary: string } {
    const seed = createSeedWorkbook();
    return this.mutate('恢复默认 11 月与 12 月预置数据', (draft) => {
      applySnapshotReplace(draft, seed);
    });
  }

  async handleApiRequest(request: Request, hooks: CoreRuntimeHooks): Promise<Response> {
    const method = request.method.toUpperCase();
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;
    const clientId = request.headers.get('x-client-id') ?? undefined;
    const queryMonthId = url.searchParams.get('monthId') ?? undefined;

    try {
      if (method === 'GET' && pathname === '/api/health') {
        const snap = this.getSnapshot();
        return jsonResponse({
          ok: true,
          version: snap.version,
          onlineCount: hooks.getOnlineCount(),
          realtime: 'ws',
          storage: 'cloudflare-do-sqlite',
        });
      }

      if (method === 'GET' && pathname === '/api/workbook') {
        const snap = this.getSnapshot();
        return jsonResponse({
          version: snap.version,
          updatedAt: snap.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: snap.workbook,
        });
      }

      if (method === 'GET' && pathname === '/api/history') {
        return jsonResponse({ entries: this.listHistory() });
      }

      // PATCH /api/workbook/market/:rowId
      const marketMatch = pathname.match(/^\/api\/workbook\/market\/([^/]+)$/);
      if (method === 'PATCH' && marketMatch) {
        const rowId = decodeURIComponent(marketMatch[1]);
        const body = (await readJsonObject(request)) as MarketRowPatchPayload;
        let meta = { monthId: '', changedField: 'market' };
        const updated = this.mutate('更新每日行情', (draft) => {
          const res = applyMarketRowPatch(draft, rowId, {
            ...body,
            monthId: body.monthId ?? queryMonthId,
          });
          meta = { monthId: res.monthId, changedField: res.changedField };
          return res.summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId: meta.monthId,
          changedRowId: rowId,
          changedField: meta.changedField,
          workbook: updated.workbook,
        });

        return jsonResponse({
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: updated.workbook,
        });
      }

      // POST /api/workbook/rows
      if (method === 'POST' && pathname === '/api/workbook/rows') {
        const body = await readJsonObject(request);
        let createdRowId = '';
        let changedMonthId = '';
        const updated = this.mutate('新增日期行', (draft) => {
          const res = applyAddRow(draft, {
            monthId: (body.monthId as string | undefined) ?? queryMonthId,
            dateLabel: body.dateLabel as string | undefined,
            rowType: body.rowType as RowType | undefined,
          });
          createdRowId = res.createdRowId;
          changedMonthId = res.monthId;
          return res.summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId,
          changedRowId: createdRowId,
          changedField: 'rowAdded',
          workbook: updated.workbook,
        });

        return jsonResponse(
          {
            version: updated.version,
            updatedAt: updated.updatedAt,
            onlineCount: hooks.getOnlineCount(),
            createdRowId,
            workbook: updated.workbook,
          },
          201,
        );
      }

      // DELETE /api/workbook/rows/:rowId
      const deleteRowMatch = pathname.match(/^\/api\/workbook\/rows\/([^/]+)$/);
      if (method === 'DELETE' && deleteRowMatch) {
        const rowId = decodeURIComponent(deleteRowMatch[1]);
        let changedMonthId = '';
        const updated = this.mutate('删除日期行', (draft) => {
          const res = applyDeleteRow(draft, rowId, queryMonthId);
          changedMonthId = res.monthId;
          return res.summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId,
          changedField: 'rowDeleted',
          workbook: updated.workbook,
        });

        return jsonResponse({
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: updated.workbook,
        });
      }

      // PATCH /api/workbook/plan/:planId
      const planMatch = pathname.match(/^\/api\/workbook\/plan\/([^/]+)$/);
      if (method === 'PATCH' && planMatch) {
        const planId = decodeURIComponent(planMatch[1]);
        const body = (await readJsonObject(request)) as PlanPatchPayload;
        let meta: {
          monthId?: string;
          changedField?: string;
          changedTierId?: SseUpdateEvent['changedTierId'];
          changedRowId?: string;
        } = {};

        const updated = this.mutate('更新本金方案', (draft) => {
          const res = applyPlanPatch(draft, planId, {
            ...body,
            monthId: body.monthId ?? queryMonthId,
          });
          meta = res;
          return res.summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId: meta.monthId,
          changedPlanId: planId,
          changedTierId: meta.changedTierId,
          changedRowId: meta.changedRowId,
          changedField: meta.changedField,
          workbook: updated.workbook,
        });

        return jsonResponse({
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: updated.workbook,
        });
      }

      // POST /api/workbook/plans
      if (method === 'POST' && pathname === '/api/workbook/plans') {
        const body = (await readJsonObject(request)) as unknown as AddPlanPayload;
        let createdPlanId = '';
        let changedMonthId = '';
        const updated = this.mutate('新增本金方案', (draft) => {
          const res = applyAddPlan(draft, {
            ...body,
            monthId: body.monthId ?? queryMonthId,
          });
          createdPlanId = res.createdPlanId;
          changedMonthId = res.monthId;
          return res.summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId,
          changedPlanId: createdPlanId,
          changedField: 'planAdded',
          workbook: updated.workbook,
        });

        return jsonResponse(
          {
            version: updated.version,
            updatedAt: updated.updatedAt,
            onlineCount: hooks.getOnlineCount(),
            createdPlanId,
            workbook: updated.workbook,
          },
          201,
        );
      }

      // DELETE /api/workbook/plans/:planId
      const deletePlanMatch = pathname.match(/^\/api\/workbook\/plans\/([^/]+)$/);
      if (method === 'DELETE' && deletePlanMatch) {
        const planId = decodeURIComponent(deletePlanMatch[1]);
        let changedMonthId = '';
        const updated = this.mutate('删除本金方案', (draft) => {
          const res = applyDeletePlan(draft, planId, queryMonthId);
          changedMonthId = res.monthId;
          return res.summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId,
          changedField: 'planDeleted',
          workbook: updated.workbook,
        });

        return jsonResponse({
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: updated.workbook,
        });
      }

      // POST /api/workbook/months
      if (method === 'POST' && pathname === '/api/workbook/months') {
        const body = (await readJsonObject(request)) as unknown as AddMonthPayload;
        let createdMonthId = '';
        const updated = this.mutate('新增月份表格', (draft) => {
          const res = applyAddMonth(draft, body);
          createdMonthId = res.createdMonthId;
          return res.summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId: createdMonthId,
          changedField: 'monthAdded',
          workbook: updated.workbook,
        });

        return jsonResponse(
          {
            version: updated.version,
            updatedAt: updated.updatedAt,
            onlineCount: hooks.getOnlineCount(),
            createdMonthId,
            workbook: updated.workbook,
          },
          201,
        );
      }

      // PATCH /api/workbook/months/:monthId
      const patchMonthMatch = pathname.match(/^\/api\/workbook\/months\/([^/]+)$/);
      if (method === 'PATCH' && patchMonthMatch) {
        const targetMonthId = decodeURIComponent(patchMonthMatch[1]);
        const body = (await readJsonObject(request)) as UpdateMonthPayload;
        const updated = this.mutate('更新月份配置', (draft) => {
          return applyUpdateMonth(draft, targetMonthId, body).summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId: targetMonthId,
          changedField: 'monthUpdated',
          workbook: updated.workbook,
        });

        return jsonResponse({
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: updated.workbook,
        });
      }

      // DELETE /api/workbook/months/:monthId
      if (method === 'DELETE' && patchMonthMatch) {
        const targetMonthId = decodeURIComponent(patchMonthMatch[1]);
        const updated = this.mutate('删除月份表格', (draft) => {
          return applyDeleteMonth(draft, targetMonthId).summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedField: 'monthDeleted',
          workbook: updated.workbook,
        });

        return jsonResponse({
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: updated.workbook,
        });
      }

      // PATCH /api/workbook/settings
      if (method === 'PATCH' && pathname === '/api/workbook/settings') {
        const body = await readJsonObject(request);
        const updated = this.mutate('更新全局表格设置', (draft) => {
          return applySettingsPatch(draft, {
            brandPrefix: body.brandPrefix as string | undefined,
            monthLabel: body.monthLabel as string | undefined,
            roundingMode: body.roundingMode as RoundingMode | undefined,
            defaultMonthId: body.defaultMonthId as string | undefined,
          }).summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedField: 'settings',
          workbook: updated.workbook,
        });

        return jsonResponse({
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: updated.workbook,
        });
      }

      // PUT /api/workbook/snapshot
      if (method === 'PUT' && pathname === '/api/workbook/snapshot') {
        const body = await readJsonObject(request);
        const nextWb = body.workbook as WorkbookState;
        const summary = typeof body.summary === 'string' ? body.summary : undefined;
        const updated = this.mutate(summary || '撤销/恢复表格操作', (draft) => {
          return applySnapshotReplace(draft, nextWb, summary).summary;
        });

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedField: 'snapshot',
          workbook: updated.workbook,
        });

        return jsonResponse({
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: updated.workbook,
        });
      }

      // POST /api/history/:id/restore
      const restoreMatch = pathname.match(/^\/api\/history\/(\d+)\/restore$/);
      if (method === 'POST' && restoreMatch) {
        const historyId = Number(restoreMatch[1]);
        const restored = this.restoreHistory(historyId);
        if (!restored) {
          return jsonResponse({ error: '历史快照不存在' }, 404);
        }

        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: restored.version,
          updatedAt: restored.updatedAt,
          summary: restored.summary,
          clientId,
          changedField: 'restore',
          workbook: restored.workbook,
        });

        return jsonResponse({
          version: restored.version,
          updatedAt: restored.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: restored.workbook,
        });
      }

      // POST /api/workbook/reset
      if (method === 'POST' && pathname === '/api/workbook/reset') {
        const reset = this.resetToSeed();
        hooks.broadcastUpdate({
          type: 'workbook_updated',
          version: reset.version,
          updatedAt: reset.updatedAt,
          summary: reset.summary,
          clientId,
          changedField: 'reset',
          workbook: reset.workbook,
        });

        return jsonResponse({
          version: reset.version,
          updatedAt: reset.updatedAt,
          onlineCount: hooks.getOnlineCount(),
          workbook: reset.workbook,
        });
      }

      return jsonResponse({ error: 'API route not found' }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Internal error';
      return jsonResponse({ error: message }, 400);
    }
  }
}
