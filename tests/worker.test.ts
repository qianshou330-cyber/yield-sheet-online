import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  HealthResponse,
  SseUpdateEvent,
  WorkbookSnapshotResponse,
} from '../shared/types.ts';
import { WorkerWorkbookCore, type SqlStorageAdapter } from '../worker/workbookCore.ts';

function createNodeSqlAdapter(db: DatabaseSync): SqlStorageAdapter {
  return {
    exec(query: string, ...bindings: unknown[]) {
      const stmt = db.prepare(query);
      const isRead = /^\s*SELECT/i.test(query);
      if (isRead) {
        const rows = stmt.all(...(bindings as SQLInputValue[])) as Record<string, unknown>[];
        return { toArray: () => rows };
      }
      stmt.run(...(bindings as SQLInputValue[]));
      return { toArray: () => [] };
    },
    transactionSync<T>(fn: () => T): T {
      db.exec('BEGIN IMMEDIATE');
      try {
        const res = fn();
        db.exec('COMMIT');
        return res;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

describe('Cloudflare Worker SQLite Durable Object Core', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: DatabaseSync;
  let core: WorkerWorkbookCore;
  let events: SseUpdateEvent[];

  const makeHooks = () => ({
    getOnlineCount: () => 2,
    broadcastUpdate: (evt: SseUpdateEvent) => {
      events.push(evt);
    },
  });

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yield-worker-test-'));
    dbPath = path.join(tmpDir, 'do.sqlite');
    db = new DatabaseSync(dbPath);
    core = new WorkerWorkbookCore(createNodeSqlAdapter(db));
    events = [];
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves CORS headers, advertises WebSocket realtime on /api/health, and persists December edits across restarts', async () => {
    const healthRes = await core.handleApiRequest(
      new Request('https://worker.example/api/health'),
      makeHooks(),
    );
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const health = (await healthRes.json()) as HealthResponse;
    expect(health.ok).toBe(true);
    expect(health.realtime).toBe('ws');
    expect(health.storage).toBe('cloudflare-do-sqlite');

    // Patch December 1st trading rate
    const patchRes = await core.handleApiRequest(
      new Request('https://worker.example/api/workbook/market/2026-12-01', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'pc-1' },
        body: JSON.stringify({
          monthId: '2026-12',
          sessionIndex: 0,
          asset: '黄金现货',
          rate: 0.72,
        }),
      }),
      makeHooks(),
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as WorkbookSnapshotResponse;
    expect(patched.version).toBe(2);
    expect(events).toHaveLength(1);
    expect(events[0].changedMonthId).toBe('2026-12');

    // Simulate Durable Object eviction & cold restart from persisted SQLite file
    db.close();
    db = new DatabaseSync(dbPath);
    core = new WorkerWorkbookCore(createNodeSqlAdapter(db));

    const getRes = await core.handleApiRequest(
      new Request('https://worker.example/api/workbook'),
      makeHooks(),
    );
    const reloaded = (await getRes.json()) as WorkbookSnapshotResponse;
    expect(reloaded.version).toBe(2);
    const dec = reloaded.workbook.months?.find((m) => m.id === '2026-12');
    expect(dec?.marketRows[0].sessions[0].asset).toBe('黄金现货');
    expect(dec?.marketRows[0].sessions[0].rate).toBe(0.72);
  });

  it('supports adding/updating months and restoring history snapshots', async () => {
    const addMonthRes = await core.handleApiRequest(
      new Request('https://worker.example/api/workbook/months', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year: 2027, month: 1, startMode: 'fresh', includeLeverage: false }),
      }),
      makeHooks(),
    );
    expect(addMonthRes.status).toBe(201);
    const added = (await addMonthRes.json()) as WorkbookSnapshotResponse & {
      createdMonthId: string;
    };
    expect(added.createdMonthId).toBe('2027-01');
    expect(added.workbook.months?.map((m) => m.id)).toEqual(['2026-11', '2026-12', '2027-01']);

    // Roll back to v1
    const histRes = await core.handleApiRequest(
      new Request('https://worker.example/api/history'),
      makeHooks(),
    );
    const { entries } = (await histRes.json()) as {
      entries: Array<{ id: number; version: number }>;
    };
    const v1 = entries.find((e) => e.version === 1)!;

    const restoreRes = await core.handleApiRequest(
      new Request(`https://worker.example/api/history/${v1.id}/restore`, { method: 'POST' }),
      makeHooks(),
    );
    expect(restoreRes.status).toBe(200);
    const restored = (await restoreRes.json()) as WorkbookSnapshotResponse;
    expect(restored.workbook.months?.map((m) => m.id)).toEqual(['2026-11', '2026-12']);
  });
});
