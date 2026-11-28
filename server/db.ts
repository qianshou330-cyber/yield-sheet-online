import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createSeedWorkbook } from '../shared/seedData.ts';
import type { HistoryEntry, WorkbookState } from '../shared/types.ts';

const MAX_HISTORY_ENTRIES = 50;

export interface StoredSnapshot {
  version: number;
  updatedAt: string;
  workbook: WorkbookState;
}

export class WorkbookStore {
  private readonly db: DatabaseSync;

  constructor(dataDir: string, dbFileName = 'yield-sheet.db') {
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = path.join(dataDir, dbFileName);
    this.db = new DatabaseSync(dbPath);

    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS workbook_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        version INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workbook_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        version INTEGER NOT NULL,
        summary TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    const existing = this.db
      .prepare('SELECT version FROM workbook_state WHERE id = 1')
      .get() as { version: number } | undefined;

    if (!existing) {
      const seed = createSeedWorkbook();
      const now = new Date().toISOString();
      const json = JSON.stringify(seed);
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db
          .prepare(
            'INSERT INTO workbook_state (id, version, payload_json, updated_at) VALUES (1, 1, ?, ?)',
          )
          .run(json, now);
        this.db
          .prepare(
            'INSERT INTO workbook_history (version, summary, payload_json, created_at) VALUES (1, ?, ?, ?)',
          )
          .run('初始化 11 月 6 套预置收益表', json, now);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  getSnapshot(): StoredSnapshot {
    const row = this.db
      .prepare('SELECT version, payload_json, updated_at FROM workbook_state WHERE id = 1')
      .get() as { version: number; payload_json: string; updated_at: string };

    return {
      version: row.version,
      updatedAt: row.updated_at,
      workbook: JSON.parse(row.payload_json) as WorkbookState,
    };
  }

  mutate(
    defaultSummary: string,
    mutator: (draft: WorkbookState) => string | void,
  ): StoredSnapshot & { summary: string } {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const current = this.getSnapshot();
      const draft: WorkbookState = structuredClone(current.workbook);
      const returnedSummary = mutator(draft);
      const summary =
        typeof returnedSummary === 'string' && returnedSummary.trim()
          ? returnedSummary.trim()
          : defaultSummary;

      const nextVersion = current.version + 1;
      const now = new Date().toISOString();
      const json = JSON.stringify(draft);

      this.db
        .prepare(
          'UPDATE workbook_state SET version = ?, payload_json = ?, updated_at = ? WHERE id = 1',
        )
        .run(nextVersion, json, now);

      this.db
        .prepare(
          'INSERT INTO workbook_history (version, summary, payload_json, created_at) VALUES (?, ?, ?, ?)',
        )
        .run(nextVersion, summary, json, now);

      this.db
        .prepare(
          `DELETE FROM workbook_history WHERE id NOT IN (
            SELECT id FROM workbook_history ORDER BY id DESC LIMIT ?
          )`,
        )
        .run(MAX_HISTORY_ENTRIES);

      this.db.exec('COMMIT');
      return {
        version: nextVersion,
        updatedAt: now,
        workbook: draft,
        summary,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  listHistory(): HistoryEntry[] {
    const rows = this.db
      .prepare(
        'SELECT id, version, summary, created_at FROM workbook_history ORDER BY id DESC LIMIT ?',
      )
      .all(MAX_HISTORY_ENTRIES) as Array<{
      id: number;
      version: number;
      summary: string;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      version: r.version,
      summary: r.summary,
      createdAt: r.created_at,
    }));
  }

  restoreHistory(historyId: number): (StoredSnapshot & { summary: string }) | null {
    const target = this.db
      .prepare('SELECT version, summary, payload_json FROM workbook_history WHERE id = ?')
      .get(historyId) as
      | { version: number; summary: string; payload_json: string }
      | undefined;

    if (!target) return null;

    const restoredWorkbook = JSON.parse(target.payload_json) as WorkbookState;
    return this.mutate(`回滚至版本 v${target.version}（${target.summary}）`, (draft) => {
      draft.brandPrefix = restoredWorkbook.brandPrefix;
      draft.monthLabel = restoredWorkbook.monthLabel;
      draft.roundingMode = restoredWorkbook.roundingMode;
      draft.marketRows = restoredWorkbook.marketRows;
      draft.plans = restoredWorkbook.plans;
    });
  }

  resetToSeed(): StoredSnapshot & { summary: string } {
    const seed = createSeedWorkbook();
    return this.mutate('恢复默认 11 月 6 套预置数据', (draft) => {
      draft.brandPrefix = seed.brandPrefix;
      draft.monthLabel = seed.monthLabel;
      draft.roundingMode = seed.roundingMode;
      draft.marketRows = seed.marketRows;
      draft.plans = seed.plans;
    });
  }

  close(): void {
    this.db.close();
  }
}
