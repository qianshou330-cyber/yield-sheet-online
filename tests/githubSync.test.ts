import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSeedWorkbook } from '../shared/seedData.ts';
import {
  decodeUtf8Base64,
  encodeUtf8Base64,
  fetchGitHubWorkbook,
  listGitHubHistory,
  saveGitHubWorkbook,
  type GitHubSyncConfig,
} from '../src/api/githubSync.ts';

const baseConfig: GitHubSyncConfig = {
  enabled: true,
  owner: 'qianshou330-cyber',
  repo: 'yield-sheet-online',
  branch: 'main',
  path: 'data/workbook.json',
  token: 'github_pat_test_123',
};

describe('GitHub repository direct sync (src/api/githubSync.ts)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('round-trips Chinese UTF-8 workbook JSON via Base64 without corruption', () => {
    const sample = JSON.stringify({
      title: 'Allin未来贵金属板块12000本金12月收益情况【普通成员】',
      asset: '白银（XAG）',
    });
    const encoded = encodeUtf8Base64(sample);
    expect(decodeUtf8Base64(encoded)).toBe(sample);
  });

  it('falls back from GitHub Contents API -> raw -> jsDelivr for unauthenticated viewers', async () => {
    const seed = createSeedWorkbook();
    const payload = {
      version: 5,
      updatedAt: '2026-12-01T10:00:00.000Z',
      summary: '[12月] 12月1日 更新行情',
      workbook: seed,
    };

    const fetchMock = vi
      .fn()
      // 1. Contents API rate-limited (403)
      .mockResolvedValueOnce(new Response('rate limit', { status: 403 }))
      // 2. raw.githubusercontent.com fails
      .mockRejectedValueOnce(new Error('network error'))
      // 3. jsDelivr CDN succeeds!
      .mockResolvedValueOnce(
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const viewerConfig: GitHubSyncConfig = { ...baseConfig, token: '' };
    const result = await fetchGitHubWorkbook(viewerConfig);
    expect(result.source).toBe('jsdelivr');
    expect(result.payload?.version).toBe(5);
    expect(result.payload?.workbook.months).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries automatically on 409 SHA conflict when committing data/workbook.json', async () => {
    const seed = createSeedWorkbook();
    const remoteBody = {
      sha: 'fresh-sha-999',
      content: encodeUtf8Base64(
        JSON.stringify({ version: 2, updatedAt: '2026-12-01T00:00:00Z', workbook: seed }),
      ),
    };

    const fetchMock = vi
      .fn()
      // 1st PUT fails with 409 stale SHA
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'conflict' }), { status: 409 }))
      // Auto GET latest SHA
      .mockResolvedValueOnce(
        new Response(JSON.stringify(remoteBody), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 2nd PUT succeeds with fresh SHA
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ content: { sha: 'new-sha-1000' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const saved = await saveGitHubWorkbook(
      baseConfig,
      {
        version: 3,
        updatedAt: '2026-12-01T12:00:00Z',
        summary: '[12月] 12月1日 第1期涨幅 → 0.72%',
        workbook: seed,
      },
      '[12月] 12月1日 第1期涨幅 → 0.72%',
      'stale-sha-111',
    );

    expect(saved.sha).toBe('new-sha-1000');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const secondPutBody = JSON.parse(String(fetchMock.mock.calls[2][1].body));
    expect(secondPutBody.sha).toBe('fresh-sha-999');
  });

  it('lists GitHub commit history for data/workbook.json cleanly', async () => {
    const commits = [
      {
        sha: 'abc123',
        commit: {
          message: 'chore(data): [12月] 12月1日 更新行情 (v4)',
          author: { date: '2026-12-01T13:00:00Z' },
        },
      },
      {
        sha: 'def456',
        commit: {
          message: 'chore(data): 初始化 11 月与 12 月收益表 (v1)',
          author: { date: '2026-11-30T10:00:00Z' },
        },
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify(commits), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const entries = await listGitHubHistory(baseConfig);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      version: 4,
      summary: '[12月] 12月1日 更新行情',
      commitSha: 'abc123',
    });
  });
});
