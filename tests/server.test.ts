import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAppServer, type AppServerHandle } from '../server/app.ts';
import type { WorkbookSnapshotResponse } from '../shared/types.ts';

describe('Collaborative backend REST + SQLite + SSE', () => {
  let tmpDir: string;
  let handle: AppServerHandle;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yield-sheet-test-'));
    handle = createAppServer({ dataDir: tmpDir });
    await new Promise<void>((resolve) => {
      handle.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = handle.server.address();
    if (!addr || typeof addr === 'string') throw new Error('No port bound');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('seeds all 6 plans/tiers and persists market updates across restarts', async () => {
    const res1 = await fetch(`${baseUrl}/api/workbook`);
    expect(res1.status).toBe(200);
    const data1 = (await res1.json()) as WorkbookSnapshotResponse;
    expect(data1.version).toBe(1);
    expect(data1.workbook.plans).toHaveLength(2);
    expect(data1.workbook.marketRows).toHaveLength(30);

    // Edit Nov 29 weekend finance & bonus rates
    const patchRes = await fetch(`${baseUrl}/api/workbook/market/nov-29`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'user-a' },
      body: JSON.stringify({ weekendBonusRate: 0.68, weekendFinanceRate: 0.3 }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as WorkbookSnapshotResponse;
    expect(patched.version).toBe(2);
    const nov29 = patched.workbook.marketRows.find((r) => r.id === 'nov-29');
    expect(nov29?.weekendBonusRate).toBe(0.68);

    // Close and re-open SQLite from same directory to verify durability
    await handle.close();
    handle = createAppServer({ dataDir: tmpDir });
    await new Promise<void>((resolve) => {
      handle.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = handle.server.address();
    if (!addr || typeof addr === 'string') throw new Error('No port bound');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const afterRestart = (await (
      await fetch(`${baseUrl}/api/workbook`)
    ).json()) as WorkbookSnapshotResponse;
    expect(afterRestart.version).toBe(2);
    expect(
      afterRestart.workbook.marketRows.find((r) => r.id === 'nov-29')?.weekendBonusRate,
    ).toBe(0.68);
  });

  it('broadcasts live SSE updates to connected collaborators and supports history rollback', async () => {
    const receivedEvents: string[] = [];

    const ssePromise = new Promise<void>((resolve, reject) => {
      const req = http.get(`${baseUrl}/api/events`, (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          receivedEvents.push(chunk);
          if (chunk.includes('event: workbook_updated')) {
            req.destroy();
            resolve();
          }
        });
      });
      req.on('error', (err) => {
        if ((err as NodeJS.ErrnoException).code !== 'ECONNRESET') reject(err);
      });
    });

    // Wait briefly for SSE subscription registration
    await new Promise((r) => setTimeout(r, 50));

    const updateRes = await fetch(`${baseUrl}/api/workbook/plan/plan-12000`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'editor-1' },
      body: JSON.stringify({ basePrincipal: 20000 }),
    });
    expect(updateRes.status).toBe(200);

    await ssePromise;
    const joined = receivedEvents.join('');
    expect(joined).toContain('event: presence');
    expect(joined).toContain('event: workbook_updated');
    expect(joined).toContain('"basePrincipal":20000');

    // Verify history & rollback to version 1
    const histRes = await fetch(`${baseUrl}/api/history`);
    const { entries } = (await histRes.json()) as {
      entries: Array<{ id: number; version: number; summary: string }>;
    };
    expect(entries.length).toBeGreaterThanOrEqual(2);
    const v1 = entries.find((e) => e.version === 1);
    expect(v1).toBeDefined();

    const rollbackRes = await fetch(`${baseUrl}/api/history/${v1!.id}/restore`, {
      method: 'POST',
    });
    expect(rollbackRes.status).toBe(200);
    const rolled = (await rollbackRes.json()) as WorkbookSnapshotResponse;
    expect(rolled.workbook.plans[0].basePrincipal).toBe(12000);
  });

  it('advertises SSE realtime on /api/health and persists December & custom months independently', async () => {
    const health = (await (await fetch(`${baseUrl}/api/health`)).json()) as {
      ok: boolean;
      realtime: string;
      storage: string;
    };
    expect(health.ok).toBe(true);
    expect(health.realtime).toBe('sse');
    expect(health.storage).toBe('node-sqlite');

    const patchDec = await fetch(`${baseUrl}/api/workbook/market/2026-12-01`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        monthId: '2026-12',
        sessionIndex: 0,
        asset: '白银',
        rate: 0.66,
      }),
    });
    expect(patchDec.status).toBe(200);
    const updated = (await patchDec.json()) as WorkbookSnapshotResponse;
    const dec = updated.workbook.months?.find((m) => m.id === '2026-12');
    expect(dec?.marketRows[0].sessions[0].asset).toBe('白银');
    expect(dec?.marketRows[0].sessions[0].rate).toBe(0.66);

    const addMonth = await fetch(`${baseUrl}/api/workbook/months`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ year: 2027, month: 1, startMode: 'fresh' }),
    });
    expect(addMonth.status).toBe(201);
  });

  it('seeds a brand-new database from seedJsonPath and preserves edits across restarts', async () => {
    const seedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yield-sheet-seed-'));
    const seedJsonPath = path.join(seedDir, 'workbook.json');
    try {
      const baseSnap = (await (await fetch(`${baseUrl}/api/workbook`)).json()) as WorkbookSnapshotResponse;
      const customWorkbook = structuredClone(baseSnap.workbook);
      customWorkbook.brandPrefix = '自建服务器实盘测试';
      fs.writeFileSync(
        seedJsonPath,
        JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), workbook: customWorkbook }),
      );

      const seededHandle = createAppServer({ dataDir: seedDir, seedJsonPath });
      try {
        expect(seededHandle.store.getSnapshot().workbook.brandPrefix).toBe('自建服务器实盘测试');
        seededHandle.store.mutate('修改标题', (draft) => {
          draft.brandPrefix = '运行后修改的标题';
        });
      } finally {
        await seededHandle.close();
      }

      // Re-open with same seedJsonPath: must preserve existing SQLite edits and NOT re-seed
      const reopened = createAppServer({ dataDir: seedDir, seedJsonPath });
      try {
        expect(reopened.store.getSnapshot().workbook.brandPrefix).toBe('运行后修改的标题');
        expect(reopened.store.getSnapshot().version).toBe(2);
      } finally {
        await reopened.close();
      }
    } finally {
      fs.rmSync(seedDir, { recursive: true, force: true });
    }
  });

  it('exposes appVersion on /api/health, supports HEAD, and rejects dotfiles and missing assets with 404', async () => {
    const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yield-sheet-static-'));
    fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><html>ok</html>');
    const staticHandle = createAppServer({ dataDir: tmpDir, staticDir });
    try {
      await new Promise<void>((resolve) => {
        staticHandle.server.listen(0, '127.0.0.1', () => resolve());
      });
      const addr = staticHandle.server.address();
      if (!addr || typeof addr === 'string') throw new Error('No port bound');
      const staticBase = `http://127.0.0.1:${addr.port}`;

      const healthRes = await fetch(`${staticBase}/api/health`);
      const healthJson = (await healthRes.json()) as { ok: boolean; appVersion?: string };
      expect(healthJson.ok).toBe(true);
      expect(typeof healthJson.appVersion).toBe('string');
      expect(healthJson.appVersion!.length).toBeGreaterThan(0);

      const headHealth = await fetch(`${staticBase}/api/health`, { method: 'HEAD' });
      expect(headHealth.status).toBe(200);

      const rootHead = await fetch(`${staticBase}/`, { method: 'HEAD' });
      expect(rootHead.status).toBe(200);

      const envProbe = await fetch(`${staticBase}/.env`);
      expect(envProbe.status).toBe(404);

      const missingAsset = await fetch(`${staticBase}/assets/does-not-exist.js`);
      expect(missingAsset.status).toBe(404);
    } finally {
      await staticHandle.close();
      fs.rmSync(staticDir, { recursive: true, force: true });
    }
  });
});
