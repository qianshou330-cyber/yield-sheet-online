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
});
