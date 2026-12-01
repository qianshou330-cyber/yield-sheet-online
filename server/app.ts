import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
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
import { CURRENT_APP_VERSION } from '../shared/releaseNotes.ts';
import {
  createEmptyReimbursementState,
  deleteReimbursementBatch,
  mergeReimbursementImport,
  updateEntryCategory,
  updateMemberAlias,
} from '../shared/reimbursement.ts';
import {
  REIMBURSEMENT_CATEGORIES,
  type ParsedReimbursementImportPayload,
  type ReimbursementCategoryId,
  type ReimbursementImportMode,
} from '../shared/reimbursementTypes.ts';
import type {
  RoundingMode,
  RowType,
  SseUpdateEvent,
  WorkbookState,
} from '../shared/types.ts';
import { WorkbookStore } from './db.ts';
import { SseHub } from './sse.ts';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

export interface AppServerOptions {
  dataDir: string;
  staticDir?: string;
  seedJsonPath?: string;
}

export interface AppServerHandle {
  server: http.Server;
  store: WorkbookStore;
  sse: SseHub;
  close: () => Promise<void>;
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown, headOnly = false): void {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(headOnly ? undefined : body);
}

async function readJsonBody(
  req: IncomingMessage,
  maxBytes = 2 * 1024 * 1024,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Request payload too large');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  const parsed = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Expected JSON object body');
  }
  return parsed as Record<string, unknown>;
}

function serveStaticFile(
  reqPath: string,
  staticDir: string,
  res: ServerResponse,
  headOnly = false,
): boolean {
  if (!fs.existsSync(staticDir)) return false;

  // Reject hidden dotfiles (e.g. /.env, /.git/config) immediately
  if (reqPath.split('/').some((seg) => seg.startsWith('.') && seg.length > 1)) {
    return false;
  }

  const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
  let targetFile = path.join(staticDir, safePath === '/' ? 'index.html' : safePath);

  if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
    // Do not fall back to index.html for missing files with explicit asset extensions
    if (safePath !== '/' && path.extname(safePath)) {
      return false;
    }
    const indexHtml = path.join(staticDir, 'index.html');
    if (!fs.existsSync(indexHtml)) return false;
    targetFile = indexHtml;
  }

  const ext = path.extname(targetFile).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const isHashedAsset = safePath.startsWith('/assets/') || safePath.startsWith('assets/');

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': isHashedAsset
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  });
  if (headOnly) {
    res.end();
  } else {
    fs.createReadStream(targetFile).pipe(res);
  }
  return true;
}

export function createAppServer(options: AppServerOptions): AppServerHandle {
  const store = new WorkbookStore(options.dataDir, undefined, options.seedJsonPath);
  const sse = new SseHub();

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const isHead = method === 'HEAD';
    const urlObj = new URL(req.url ?? '/', 'http://localhost');
    const pathname = urlObj.pathname;
    const queryMonthId = urlObj.searchParams.get('monthId') ?? undefined;

    // Basic CORS support for cross-origin frontends (e.g. GitHub Pages -> custom backend)
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Client-Id');

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      const clientId =
        typeof req.headers['x-client-id'] === 'string'
          ? req.headers['x-client-id']
          : undefined;

      if ((method === 'GET' || isHead) && pathname === '/api/health') {
        const snap = store.getSnapshot();
        sendJson(
          res,
          200,
          {
            ok: true,
            version: snap.version,
            onlineCount: sse.getOnlineCount(),
            realtime: 'sse',
            storage: 'node-sqlite',
            appVersion: CURRENT_APP_VERSION,
          },
          isHead,
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/workbook') {
        const snap = store.getSnapshot();
        sendJson(res, 200, {
          version: snap.version,
          updatedAt: snap.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: snap.workbook,
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.write(': connected\n\n');
        sse.addClient(res);
        req.on('close', () => {
          sse.removeClient(res);
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/history') {
        sendJson(res, 200, { entries: store.listHistory() });
        return;
      }

      // PATCH /api/workbook/market/:rowId
      const marketMatch = pathname.match(/^\/api\/workbook\/market\/([^/]+)$/);
      if (method === 'PATCH' && marketMatch) {
        const rowId = decodeURIComponent(marketMatch[1]);
        const body = (await readJsonBody(req)) as MarketRowPatchPayload;
        let meta = { monthId: '', changedField: 'market' };

        const updated = store.mutate('更新每日行情', (draft) => {
          const result = applyMarketRowPatch(draft, rowId, {
            ...body,
            monthId: body.monthId ?? queryMonthId,
          });
          meta = { monthId: result.monthId, changedField: result.changedField };
          return result.summary;
        });

        sse.broadcastUpdate({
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

        sendJson(res, 200, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: updated.workbook,
        });
        return;
      }

      // POST /api/workbook/rows
      if (method === 'POST' && pathname === '/api/workbook/rows') {
        const body = await readJsonBody(req);
        let createdRowId = '';
        let changedMonthId = '';

        const updated = store.mutate('新增日期行', (draft) => {
          const result = applyAddRow(draft, {
            monthId: (body.monthId as string | undefined) ?? queryMonthId,
            dateLabel: body.dateLabel as string | undefined,
            rowType: body.rowType as RowType | undefined,
          });
          createdRowId = result.createdRowId;
          changedMonthId = result.monthId;
          return result.summary;
        });

        sse.broadcastUpdate({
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

        sendJson(res, 201, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          createdRowId,
          workbook: updated.workbook,
        });
        return;
      }

      // DELETE /api/workbook/rows/:rowId
      const deleteRowMatch = pathname.match(/^\/api\/workbook\/rows\/([^/]+)$/);
      if (method === 'DELETE' && deleteRowMatch) {
        const rowId = decodeURIComponent(deleteRowMatch[1]);
        let changedMonthId = '';

        const updated = store.mutate('删除日期行', (draft) => {
          const result = applyDeleteRow(draft, rowId, queryMonthId);
          changedMonthId = result.monthId;
          return result.summary;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId,
          changedField: 'rowDeleted',
          workbook: updated.workbook,
        });

        sendJson(res, 200, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: updated.workbook,
        });
        return;
      }

      // PATCH /api/workbook/plan/:planId
      const planMatch = pathname.match(/^\/api\/workbook\/plan\/([^/]+)$/);
      if (method === 'PATCH' && planMatch) {
        const planId = decodeURIComponent(planMatch[1]);
        const body = (await readJsonBody(req)) as PlanPatchPayload;
        let meta: {
          monthId?: string;
          changedField?: string;
          changedTierId?: SseUpdateEvent['changedTierId'];
          changedRowId?: string;
        } = {};

        const updated = store.mutate('更新本金方案', (draft) => {
          const result = applyPlanPatch(draft, planId, {
            ...body,
            monthId: body.monthId ?? queryMonthId,
          });
          meta = result;
          return result.summary;
        });

        sse.broadcastUpdate({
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

        sendJson(res, 200, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: updated.workbook,
        });
        return;
      }

      // POST /api/workbook/plans
      if (method === 'POST' && pathname === '/api/workbook/plans') {
        const body = (await readJsonBody(req)) as unknown as AddPlanPayload;
        let createdPlanId = '';
        let changedMonthId = '';

        const updated = store.mutate('新增本金方案', (draft) => {
          const result = applyAddPlan(draft, {
            ...body,
            monthId: body.monthId ?? queryMonthId,
          });
          createdPlanId = result.createdPlanId;
          changedMonthId = result.monthId;
          return result.summary;
        });

        sse.broadcastUpdate({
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

        sendJson(res, 201, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          createdPlanId,
          workbook: updated.workbook,
        });
        return;
      }

      // DELETE /api/workbook/plans/:planId
      const deletePlanMatch = pathname.match(/^\/api\/workbook\/plans\/([^/]+)$/);
      if (method === 'DELETE' && deletePlanMatch) {
        const planId = decodeURIComponent(deletePlanMatch[1]);
        let changedMonthId = '';

        const updated = store.mutate('删除本金方案', (draft) => {
          const result = applyDeletePlan(draft, planId, queryMonthId);
          changedMonthId = result.monthId;
          return result.summary;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId,
          changedField: 'planDeleted',
          workbook: updated.workbook,
        });

        sendJson(res, 200, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: updated.workbook,
        });
        return;
      }

      // POST /api/workbook/months
      if (method === 'POST' && pathname === '/api/workbook/months') {
        const body = (await readJsonBody(req)) as unknown as AddMonthPayload;
        let createdMonthId = '';

        const updated = store.mutate('新增月份表格', (draft) => {
          const result = applyAddMonth(draft, body);
          createdMonthId = result.createdMonthId;
          return result.summary;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId: createdMonthId,
          changedField: 'monthAdded',
          workbook: updated.workbook,
        });

        sendJson(res, 201, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          createdMonthId,
          workbook: updated.workbook,
        });
        return;
      }

      // PATCH / DELETE /api/workbook/months/:monthId
      const monthMatch = pathname.match(/^\/api\/workbook\/months\/([^/]+)$/);
      if (method === 'PATCH' && monthMatch) {
        const targetMonthId = decodeURIComponent(monthMatch[1]);
        const body = (await readJsonBody(req)) as UpdateMonthPayload;

        const updated = store.mutate('更新月份配置', (draft) => {
          return applyUpdateMonth(draft, targetMonthId, body).summary;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedMonthId: targetMonthId,
          changedField: 'monthUpdated',
          workbook: updated.workbook,
        });

        sendJson(res, 200, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: updated.workbook,
        });
        return;
      }

      if (method === 'DELETE' && monthMatch) {
        const targetMonthId = decodeURIComponent(monthMatch[1]);
        const updated = store.mutate('删除月份表格', (draft) => {
          return applyDeleteMonth(draft, targetMonthId).summary;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedField: 'monthDeleted',
          workbook: updated.workbook,
        });

        sendJson(res, 200, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: updated.workbook,
        });
        return;
      }

      // PATCH /api/workbook/settings
      if (method === 'PATCH' && pathname === '/api/workbook/settings') {
        const body = await readJsonBody(req);
        const updated = store.mutate('更新全局表格设置', (draft) => {
          return applySettingsPatch(draft, {
            brandPrefix: body.brandPrefix as string | undefined,
            monthLabel: body.monthLabel as string | undefined,
            roundingMode: body.roundingMode as RoundingMode | undefined,
            defaultMonthId: body.defaultMonthId as string | undefined,
          }).summary;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedField: 'settings',
          workbook: updated.workbook,
        });

        sendJson(res, 200, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: updated.workbook,
        });
        return;
      }

      // PUT /api/workbook/snapshot (for collaborative undo/redo & JSON restore)
      if (method === 'PUT' && pathname === '/api/workbook/snapshot') {
        const body = await readJsonBody(req);
        const nextWb = body.workbook as WorkbookState;
        const summary = typeof body.summary === 'string' ? body.summary : undefined;
        const updated = store.mutate(summary || '撤销/恢复表格操作', (draft) => {
          return applySnapshotReplace(draft, nextWb, summary).summary;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedField: 'snapshot',
          workbook: updated.workbook,
        });

        sendJson(res, 200, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: updated.workbook,
        });
        return;
      }

      // POST /api/history/:id/restore
      const restoreMatch = pathname.match(/^\/api\/history\/(\d+)\/restore$/);
      if (method === 'POST' && restoreMatch) {
        const historyId = Number(restoreMatch[1]);
        const restored = store.restoreHistory(historyId);
        if (!restored) {
          sendJson(res, 404, { error: 'History snapshot not found' });
          return;
        }

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: restored.version,
          updatedAt: restored.updatedAt,
          summary: restored.summary,
          clientId,
          changedField: 'restore',
          workbook: restored.workbook,
        });

        sendJson(res, 200, {
          version: restored.version,
          updatedAt: restored.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: restored.workbook,
        });
        return;
      }

      // POST /api/workbook/reset
      if (method === 'POST' && pathname === '/api/workbook/reset') {
        const reset = store.resetToSeed();
        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: reset.version,
          updatedAt: reset.updatedAt,
          summary: reset.summary,
          clientId,
          changedField: 'reset',
          workbook: reset.workbook,
        });

        sendJson(res, 200, {
          version: reset.version,
          updatedAt: reset.updatedAt,
          onlineCount: sse.getOnlineCount(),
          workbook: reset.workbook,
        });
        return;
      }

      // ============================================================
      // Reimbursement & Hierarchy Analytics APIs (Isolated SQLite Table)
      // ============================================================

      // GET /api/reimbursements
      if ((method === 'GET' || isHead) && pathname === '/api/reimbursements') {
        const snap = store.getReimbursementSnapshot();
        sendJson(res, 200, snap, isHead);
        return;
      }

      // POST /api/reimbursements/import
      if (method === 'POST' && pathname === '/api/reimbursements/import') {
        const body = await readJsonBody(req, 10 * 1024 * 1024);
        const mode: ReimbursementImportMode =
          body.mode === 'replace' ? 'replace' : 'merge';
        const rawPayload = body.payload as Partial<ParsedReimbursementImportPayload> | undefined;
        if (!rawPayload || !Array.isArray(rawPayload.entries)) {
          sendJson(res, 400, { error: '无效的报销导入数据格式' });
          return;
        }
        const normalizedPayload: ParsedReimbursementImportPayload = {
          batchLabel: String(rawPayload.batchLabel ?? '').trim() || '导入账单',
          fileName: String(rawPayload.fileName ?? '').trim() || 'import.xlsx',
          totalRowsScanned: Number(rawPayload.totalRowsScanned) || rawPayload.entries.length,
          members:
            rawPayload.members && typeof rawPayload.members === 'object'
              ? rawPayload.members
              : {},
          entries: rawPayload.entries,
        };

        let entriesAdded = 0;
        let duplicatesSkipped = 0;
        let batchId = '';

        const updated = store.mutateReimbursement((current) => {
          const merged = mergeReimbursementImport(current, normalizedPayload, mode);
          entriesAdded = merged.entriesAdded;
          duplicatesSkipped = merged.duplicatesSkipped;
          batchId = merged.batchId;
          return merged.nextState;
        });

        const summary = `导入报销账单「${normalizedPayload.batchLabel}」（新增 ${entriesAdded} 笔）`;
        sse.broadcastReimbursementUpdate({
          version: updated.version,
          updatedAt: updated.updatedAt,
          clientId,
          summary,
        });

        sendJson(res, 200, {
          ...updated,
          entriesAdded,
          duplicatesSkipped,
          batchId,
        });
        return;
      }

      // PATCH /api/reimbursements/alias
      if (method === 'PATCH' && pathname === '/api/reimbursements/alias') {
        const body = await readJsonBody(req);
        const username = String(body.username ?? '').trim();
        const alias = String(body.alias ?? '').trim();
        if (!username) {
          sendJson(res, 400, { error: '缺少成员账号 username' });
          return;
        }
        const updated = store.mutateReimbursement((current) =>
          updateMemberAlias(current, username, alias),
        );
        sse.broadcastReimbursementUpdate({
          version: updated.version,
          updatedAt: updated.updatedAt,
          clientId,
          summary: alias ? `备注成员 ${username} 为「${alias}」` : `清除成员 ${username} 备注名`,
        });
        sendJson(res, 200, updated);
        return;
      }

      // PATCH /api/reimbursements/entry/:id
      const entryPatchMatch = pathname.match(/^\/api\/reimbursements\/entry\/([^/]+)$/);
      if (method === 'PATCH' && entryPatchMatch) {
        const entryId = decodeURIComponent(entryPatchMatch[1]);
        const body = await readJsonBody(req);
        const category = String(body.category ?? '').trim() as ReimbursementCategoryId;
        if (!category || !(category in REIMBURSEMENT_CATEGORIES)) {
          sendJson(res, 400, { error: '无效的报销分类' });
          return;
        }
        const updated = store.mutateReimbursement((current) =>
          updateEntryCategory(current, entryId, category),
        );
        sse.broadcastReimbursementUpdate({
          version: updated.version,
          updatedAt: updated.updatedAt,
          clientId,
          summary: `调整单笔报销分类为「${REIMBURSEMENT_CATEGORIES[category].label}」`,
        });
        sendJson(res, 200, updated);
        return;
      }

      // DELETE /api/reimbursements/batch/:batchId
      const batchDelMatch = pathname.match(/^\/api\/reimbursements\/batch\/([^/]+)$/);
      if (method === 'DELETE' && batchDelMatch) {
        const batchId = decodeURIComponent(batchDelMatch[1]);
        const updated = store.mutateReimbursement((current) =>
          deleteReimbursementBatch(current, batchId),
        );
        sse.broadcastReimbursementUpdate({
          version: updated.version,
          updatedAt: updated.updatedAt,
          clientId,
          summary: '撤销删除一次报销导入批次',
        });
        sendJson(res, 200, updated);
        return;
      }

      // POST /api/reimbursements/clear
      if (method === 'POST' && pathname === '/api/reimbursements/clear') {
        const body = await readJsonBody(req);
        const keepAliases = body.keepAliases !== false;
        const updated = store.mutateReimbursement((current) => ({
          ...createEmptyReimbursementState(),
          aliases: keepAliases ? { ...current.aliases } : {},
        }));
        sse.broadcastReimbursementUpdate({
          version: updated.version,
          updatedAt: updated.updatedAt,
          clientId,
          summary: '清空报销统计记录',
        });
        sendJson(res, 200, updated);
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API endpoint not found' }, isHead);
        return;
      }

      if (
        (method === 'GET' || isHead) &&
        options.staticDir &&
        serveStaticFile(pathname, options.staticDir, res, isHead)
      ) {
        return;
      }

      sendJson(res, 404, { error: 'Not found' }, isHead);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Internal server error';
      const status =
        message.includes('not found') ||
        message.includes('Not found') ||
        message.includes('未找到')
          ? 404
          : 400;
      sendJson(res, status, { error: message });
    }
  });

  return {
    server,
    store,
    sse,
    close: async () => {
      sse.closeAll();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      store.close();
    },
  };
}
