import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import {
  TIER_METAS,
  type DailyMarketRow,
  type PrincipalPlan,
  type RoundingMode,
  type RowType,
  type TierId,
  type WorkbookState,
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

const VALID_TIERS = new Set<TierId>(['regular', 'promoter', 'partner']);

export interface AppServerOptions {
  dataDir: string;
  staticDir?: string;
}

export interface AppServerHandle {
  server: http.Server;
  store: WorkbookStore;
  sse: SseHub;
  close: () => Promise<void>;
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 2 * 1024 * 1024) {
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

function parseNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) {
    throw new Error('Invalid numeric value');
  }
  return num;
}

function parseFiniteNumber(val: unknown, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num)) {
    throw new Error('Invalid numeric value');
  }
  return num;
}

function nextRowId(rows: DailyMarketRow[]): string {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${rows.length + 1}`;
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

function serveStaticFile(
  reqPath: string,
  staticDir: string,
  res: ServerResponse,
): boolean {
  if (!fs.existsSync(staticDir)) return false;

  const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
  let targetFile = path.join(staticDir, safePath === '/' ? 'index.html' : safePath);

  if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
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
  fs.createReadStream(targetFile).pipe(res);
  return true;
}

export function createAppServer(options: AppServerOptions): AppServerHandle {
  const store = new WorkbookStore(options.dataDir);
  const sse = new SseHub();

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const urlObj = new URL(req.url ?? '/', 'http://localhost');
    const pathname = urlObj.pathname;

    // Basic CORS support for flexible local or reverse-proxy setups
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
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

      if (method === 'GET' && pathname === '/api/health') {
        const snap = store.getSnapshot();
        sendJson(res, 200, {
          ok: true,
          version: snap.version,
          onlineCount: sse.getOnlineCount(),
        });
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
        const body = await readJsonBody(req);
        let summaryText = '更新每日行情';
        let changedField = 'market';

        const updated = store.mutate(summaryText, (draft) => {
          const row = draft.marketRows.find((r) => r.id === rowId);
          if (!row) throw new Error('Row not found');

          const parts: string[] = [];

          if (typeof body.dateLabel === 'string') {
            row.dateLabel = body.dateLabel.trim() || row.dateLabel;
            changedField = 'dateLabel';
            parts.push(`日期 → ${row.dateLabel}`);
          }

          if (body.rowType === 'trading' || body.rowType === 'weekend') {
            row.rowType = body.rowType as RowType;
            changedField = 'rowType';
            if (row.rowType === 'weekend' && row.weekendFinanceRate === null) {
              row.weekendFinanceRate = 0.3;
            }
            parts.push(row.rowType === 'weekend' ? '切换为周末理财日' : '切换为交易日');
          }

          if (typeof body.sessionIndex === 'number') {
            const idx = body.sessionIndex;
            if (idx < 0 || idx > 3) throw new Error('Invalid sessionIndex');
            const target = row.sessions[idx];
            if (typeof body.asset === 'string') {
              target.asset = body.asset.trim();
              changedField = `s${idx}-asset`;
              parts.push(`第${idx + 1}期品种 → ${target.asset || '空'}`);
            }
            if ('rate' in body) {
              target.rate = parseNullableNumber(body.rate);
              changedField = `s${idx}-rate`;
              parts.push(
                `第${idx + 1}期涨幅 → ${target.rate === null ? '空' : `${target.rate}%`}`,
              );
            }
            if (typeof body.isLossComp === 'boolean') {
              target.isLossComp = body.isLossComp;
              changedField = `s${idx}-rate`;
              parts.push(target.isLossComp ? `第${idx + 1}期标记亏损补` : `第${idx + 1}期取消亏损补`);
            }
          }

          if ('weekendBonusRate' in body) {
            row.weekendBonusRate = parseNullableNumber(body.weekendBonusRate);
            changedField = 'weekendBonusRate';
            parts.push(
              `周末增值利率 → ${row.weekendBonusRate === null ? '空' : `${row.weekendBonusRate}%`}`,
            );
          }

          if (typeof body.weekendBonusLossComp === 'boolean') {
            row.weekendBonusLossComp = body.weekendBonusLossComp;
            changedField = 'weekendBonusRate';
            parts.push(row.weekendBonusLossComp ? '周末增值标记亏损补' : '周末增值取消亏损补');
          }

          if ('weekendFinanceRate' in body) {
            row.weekendFinanceRate = parseNullableNumber(body.weekendFinanceRate);
            changedField = 'weekendFinanceRate';
            parts.push(
              `周末理财利率 → ${row.weekendFinanceRate === null ? '空' : `${row.weekendFinanceRate}%`}`,
            );
          }

          summaryText = `${row.dateLabel} ${parts.join('，') || '更新行情'}`;
          return summaryText;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedRowId: rowId,
          changedField,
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
        const rowType: RowType = body.rowType === 'weekend' ? 'weekend' : 'trading';
        let createdId = '';
        let createdDate = '';

        const updated = store.mutate('新增日期行', (draft) => {
          createdDate =
            typeof body.dateLabel === 'string' && body.dateLabel.trim()
              ? body.dateLabel.trim()
              : inferNextDateLabel(draft.marketRows);
          createdId = nextRowId(draft.marketRows);
          draft.marketRows.push({
            id: createdId,
            dateLabel: createdDate,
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
          return `新增日期行 ${createdDate}`;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedRowId: createdId,
          changedField: 'rowAdded',
          workbook: updated.workbook,
        });

        sendJson(res, 201, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          createdRowId: createdId,
          workbook: updated.workbook,
        });
        return;
      }

      // DELETE /api/workbook/rows/:rowId
      const deleteRowMatch = pathname.match(/^\/api\/workbook\/rows\/([^/]+)$/);
      if (method === 'DELETE' && deleteRowMatch) {
        const rowId = decodeURIComponent(deleteRowMatch[1]);
        const updated = store.mutate('删除日期行', (draft) => {
          if (draft.marketRows.length <= 1) {
            throw new Error('至少保留一行日期记录');
          }
          const idx = draft.marketRows.findIndex((r) => r.id === rowId);
          if (idx === -1) throw new Error('Row not found');
          const removedDate = draft.marketRows[idx].dateLabel;
          draft.marketRows.splice(idx, 1);
          for (const plan of draft.plans) {
            for (const tierKey of Object.keys(plan.tiers) as TierId[]) {
              delete plan.tiers[tierKey].rowNotes[rowId];
            }
          }
          return `删除日期行 ${removedDate}`;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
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
        const body = await readJsonBody(req);
        let summaryText = '更新本金方案';
        let changedRowId: string | undefined;
        let changedTierId: TierId | undefined;
        let changedField = 'plan';

        const updated = store.mutate(summaryText, (draft) => {
          const plan = draft.plans.find((p) => p.id === planId);
          if (!plan) throw new Error('Plan not found');

          if (typeof body.name === 'string' && body.name.trim()) {
            plan.name = body.name.trim();
            summaryText = `修改方案名称 → ${plan.name}`;
          }

          if ('basePrincipal' in body) {
            const val = parseFiniteNumber(body.basePrincipal, plan.basePrincipal);
            if (val < 0) throw new Error('初始本金不能为负数');
            plan.basePrincipal = Math.round(val * 100) / 100;
            changedField = 'basePrincipal';
            summaryText = `修改 ${plan.name} 初始本金 → ${plan.basePrincipal}`;
          }

          if (typeof body.tierId === 'string') {
            if (!VALID_TIERS.has(body.tierId as TierId)) {
              throw new Error('Invalid tierId');
            }
            const tierId = body.tierId as TierId;
            changedTierId = tierId;
            const tierCfg = plan.tiers[tierId];

            if ('titleOverride' in body) {
              tierCfg.titleOverride =
                typeof body.titleOverride === 'string' ? body.titleOverride.trim() : '';
              changedField = 'title';
              summaryText = `修改 ${plan.name}【${TIER_METAS[tierId].label}】表格标题`;
            }

            if (typeof body.rowId === 'string') {
              changedRowId = body.rowId;
              changedField = 'remark';
              const existing = tierCfg.rowNotes[body.rowId] ?? {};
              const nextNote = { ...existing };

              if ('openingAdjustment' in body) {
                const v = parseFiniteNumber(body.openingAdjustment, 0);
                nextNote.openingAdjustment = v === 0 ? undefined : Math.round(v * 100) / 100;
              }
              if ('closingAdjustment' in body) {
                const v = parseFiniteNumber(body.closingAdjustment, 0);
                nextNote.closingAdjustment = v === 0 ? undefined : Math.round(v * 100) / 100;
              }
              if ('remark' in body) {
                const txt = typeof body.remark === 'string' ? body.remark.trim() : '';
                nextNote.remark = txt || undefined;
              }

              if (
                nextNote.openingAdjustment === undefined &&
                nextNote.closingAdjustment === undefined &&
                nextNote.remark === undefined
              ) {
                delete tierCfg.rowNotes[body.rowId];
              } else {
                tierCfg.rowNotes[body.rowId] = nextNote;
              }

              const targetRow = draft.marketRows.find((r) => r.id === body.rowId);
              summaryText = `更新 ${plan.name}【${TIER_METAS[tierId].label}】${targetRow?.dateLabel ?? ''} 备注/资金变动`;
            }
          }
          return summaryText;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: updated.summary,
          clientId,
          changedPlanId: planId,
          changedTierId,
          changedRowId,
          changedField,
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
        const body = await readJsonBody(req);
        const basePrincipal = parseFiniteNumber(body.basePrincipal, 10000);
        if (basePrincipal <= 0) throw new Error('初始本金必须大于 0');
        const autoLeverage2x = body.autoLeverage2x !== false;
        const promoterReward = parseFiniteNumber(body.promoterReward, 0);
        const partnerReward = parseFiniteNumber(body.partnerReward, 0);

        const formattedBase = Number.isInteger(basePrincipal)
          ? basePrincipal.toLocaleString('en-US')
          : String(basePrincipal);
        const planName =
          typeof body.name === 'string' && body.name.trim()
            ? body.name.trim()
            : `${formattedBase} 本金方案`;

        const newPlanId = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

        const updated = store.mutate(`新增本金方案 ${planName}`, (draft) => {
          const firstRowId = draft.marketRows[0]?.id;
          const sixthRowId = draft.marketRows[5]?.id;
          const leverage = autoLeverage2x ? Math.round(basePrincipal * 2 * 100) / 100 : 0;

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
            id: newPlanId,
            name: planName,
            basePrincipal: Math.round(basePrincipal * 100) / 100,
            tiers: {
              regular: { rowNotes: makeNotes(0, '') },
              promoter: { rowNotes: makeNotes(promoterReward, '推荐奖励') },
              partner: { rowNotes: makeNotes(partnerReward, '当月分享5人推荐奖励共') },
            },
          });
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: `新增本金方案 ${planName}`,
          clientId,
          changedPlanId: newPlanId,
          changedField: 'planAdded',
          workbook: updated.workbook,
        });

        sendJson(res, 201, {
          version: updated.version,
          updatedAt: updated.updatedAt,
          onlineCount: sse.getOnlineCount(),
          createdPlanId: newPlanId,
          workbook: updated.workbook,
        });
        return;
      }

      // DELETE /api/workbook/plans/:planId
      const deletePlanMatch = pathname.match(/^\/api\/workbook\/plans\/([^/]+)$/);
      if (method === 'DELETE' && deletePlanMatch) {
        const planId = decodeURIComponent(deletePlanMatch[1]);
        let removedName = '';
        const updated = store.mutate('删除本金方案', (draft) => {
          if (draft.plans.length <= 1) {
            throw new Error('至少保留一个本金方案');
          }
          const idx = draft.plans.findIndex((p) => p.id === planId);
          if (idx === -1) throw new Error('Plan not found');
          removedName = draft.plans[idx].name;
          draft.plans.splice(idx, 1);
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: `删除本金方案 ${removedName}`,
          clientId,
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

      // PATCH /api/workbook/settings
      if (method === 'PATCH' && pathname === '/api/workbook/settings') {
        const body = await readJsonBody(req);
        const updated = store.mutate('更新全局表格设置', (draft) => {
          if (typeof body.brandPrefix === 'string') {
            draft.brandPrefix = body.brandPrefix.trim() || draft.brandPrefix;
          }
          if (typeof body.monthLabel === 'string') {
            draft.monthLabel = body.monthLabel.trim() || draft.monthLabel;
          }
          if (body.roundingMode === 'trunc' || body.roundingMode === 'round') {
            draft.roundingMode = body.roundingMode as RoundingMode;
          }
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary: '更新全局表格设置',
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

      // PUT /api/workbook/snapshot (for collaborative undo/redo)
      if (method === 'PUT' && pathname === '/api/workbook/snapshot') {
        const body = await readJsonBody(req);
        const nextWb = body.workbook as WorkbookState | undefined;
        const summary =
          typeof body.summary === 'string' && body.summary.trim()
            ? body.summary.trim()
            : '撤销/恢复表格操作';
        if (!nextWb || !Array.isArray(nextWb.marketRows) || !Array.isArray(nextWb.plans)) {
          throw new Error('Invalid workbook snapshot');
        }
        const updated = store.mutate(summary, (draft) => {
          draft.brandPrefix = nextWb.brandPrefix;
          draft.monthLabel = nextWb.monthLabel;
          draft.roundingMode = nextWb.roundingMode;
          draft.marketRows = nextWb.marketRows;
          draft.plans = nextWb.plans;
        });

        sse.broadcastUpdate({
          type: 'workbook_updated',
          version: updated.version,
          updatedAt: updated.updatedAt,
          summary,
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

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API endpoint not found' });
        return;
      }

      if (options.staticDir && serveStaticFile(pathname, options.staticDir, res)) {
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Internal server error';
      const status =
        message.includes('not found') || message.includes('Not found') ? 404 : 400;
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
