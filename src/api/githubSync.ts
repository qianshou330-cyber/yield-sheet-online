import { normalizeWorkbook } from '../../shared/seedData.ts';
import type { HistoryEntry, WorkbookState } from '../../shared/types.ts';

export interface GitHubSyncConfig {
  enabled: boolean;
  owner: string;
  repo: string;
  branch: string;
  path: string;
  token: string;
}

export interface GitHubStoredPayload {
  version: number;
  updatedAt: string;
  summary?: string;
  workbook: WorkbookState;
}

export interface GitHubCommitHistoryEntry extends HistoryEntry {
  commitSha: string;
}

const GITHUB_CONFIG_KEY = 'yield_sheet_github_sync_v1';

export function inferDefaultGitHubRepo(): { owner: string; repo: string } {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host.endsWith('.github.io')) {
      const owner = host.slice(0, -'.github.io'.length);
      const firstSeg = window.location.pathname.split('/').filter(Boolean)[0];
      if (owner && firstSeg) {
        return { owner, repo: firstSeg };
      }
    }
  }
  return { owner: 'qianshou330-cyber', repo: 'yield-sheet-online' };
}

export function getDefaultGitHubConfig(): GitHubSyncConfig {
  const { owner, repo } = inferDefaultGitHubRepo();
  return {
    enabled: true,
    owner,
    repo,
    branch: 'main',
    path: 'data/workbook.json',
    token: '',
  };
}

export function readGitHubConfig(): GitHubSyncConfig {
  const defaults = getDefaultGitHubConfig();
  try {
    const raw = localStorage.getItem(GITHUB_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GitHubSyncConfig>;
    return {
      enabled: parsed.enabled !== false,
      owner: (parsed.owner || defaults.owner).trim(),
      repo: (parsed.repo || defaults.repo).trim(),
      branch: (parsed.branch || defaults.branch).trim(),
      path: (parsed.path || defaults.path).trim().replace(/^\/+/, ''),
      token: (parsed.token || '').trim(),
    };
  } catch {
    return defaults;
  }
}

export function saveGitHubConfig(next: Partial<GitHubSyncConfig>): GitHubSyncConfig {
  const current = readGitHubConfig();
  const merged: GitHubSyncConfig = {
    enabled: next.enabled ?? current.enabled,
    owner: (next.owner ?? current.owner).trim() || current.owner,
    repo: (next.repo ?? current.repo).trim() || current.repo,
    branch: (next.branch ?? current.branch).trim() || 'main',
    path: (next.path ?? current.path).trim().replace(/^\/+/, '') || 'data/workbook.json',
    token: (next.token ?? current.token).trim(),
  };
  try {
    localStorage.setItem(GITHUB_CONFIG_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage restrictions
  }
  return merged;
}

export function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function decodeUtf8Base64(base64: string): string {
  const cleaned = base64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function parseGitHubPayload(raw: unknown): GitHubStoredPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<GitHubStoredPayload> & Partial<WorkbookState>;
  const wbCandidate = obj.workbook ?? (obj as WorkbookState);
  const hasMonths = Array.isArray(wbCandidate?.months) && wbCandidate.months.length > 0;
  const hasLegacy =
    Array.isArray(wbCandidate?.marketRows) && Array.isArray(wbCandidate?.plans);
  if (!wbCandidate || (!hasMonths && !hasLegacy)) return null;

  return {
    version: typeof obj.version === 'number' && obj.version > 0 ? obj.version : 1,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt
        ? obj.updatedAt
        : new Date().toISOString(),
    summary: typeof obj.summary === 'string' ? obj.summary : undefined,
    workbook: normalizeWorkbook(wbCandidate),
  };
}

function makeGitHubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

function encodeRepoPath(filePath: string): string {
  return filePath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 7000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function fetchGitHubWorkbook(
  config: GitHubSyncConfig,
  refOverride?: string,
): Promise<{
  payload: GitHubStoredPayload | null;
  sha: string | null;
  source: 'api' | 'raw' | 'jsdelivr' | 'missing';
}> {
  const ref = refOverride || config.branch;
  const encodedPath = encodeRepoPath(config.path);
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`;

  // Tier 1: GitHub Contents API (zero-cache real-time read + returns file SHA)
  try {
    const res = await fetchWithTimeout(apiUrl, {
      cache: 'no-store',
      headers: makeGitHubHeaders(config.token),
    });
    if (res.status === 404) {
      return { payload: null, sha: null, source: 'missing' };
    }
    if (res.ok) {
      const data = (await res.json()) as { content?: string; sha?: string };
      if (typeof data.content === 'string') {
        const text = decodeUtf8Base64(data.content);
        const parsed = parseGitHubPayload(JSON.parse(text));
        if (parsed) {
          return { payload: parsed, sha: data.sha ?? null, source: 'api' };
        }
      }
    }
  } catch {
    // Fall through to raw / CDN fallbacks for unauthenticated viewers or constrained networks
  }

  // Tier 2: raw.githubusercontent.com (public repo fallback, no API rate limit)
  if (!config.token) {
    const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/${encodeURIComponent(ref)}/${encodedPath}?t=${Date.now()}`;
    try {
      const res = await fetchWithTimeout(rawUrl, { cache: 'no-store' });
      if (res.status === 404) {
        return { payload: null, sha: null, source: 'missing' };
      }
      if (res.ok) {
        const parsed = parseGitHubPayload(await res.json());
        if (parsed) {
          return { payload: parsed, sha: null, source: 'raw' };
        }
      }
    } catch {
      // fall through to jsDelivr
    }

    // Tier 3: jsDelivr CDN fallback (fast in mainland China / WeChat)
    const cdnUrl = `https://cdn.jsdelivr.net/gh/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}@${encodeURIComponent(ref)}/${encodedPath}?t=${Date.now()}`;
    try {
      const res = await fetchWithTimeout(cdnUrl, { cache: 'no-store' });
      if (res.ok) {
        const parsed = parseGitHubPayload(await res.json());
        if (parsed) {
          return { payload: parsed, sha: null, source: 'jsdelivr' };
        }
      }
    } catch {
      // ignore
    }
  }

  throw new Error('无法读取 GitHub 仓库数据，请检查网络或仓库名称');
}

export async function saveGitHubWorkbook(
  config: GitHubSyncConfig,
  payload: GitHubStoredPayload,
  summary: string,
  knownSha?: string | null,
): Promise<{ sha: string }> {
  if (!config.token.trim()) {
    throw new Error('尚未配置 GitHub Token，无法写入仓库');
  }

  const encodedPath = encodeRepoPath(config.path);
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`;

  const attemptPut = async (sha: string | null): Promise<Response> => {
    const body: Record<string, unknown> = {
      message: `chore(data): ${summary} (v${payload.version})`,
      content: encodeUtf8Base64(JSON.stringify(payload, null, 2) + '\n'),
      branch: config.branch,
    };
    if (sha) {
      body.sha = sha;
    }
    return fetchWithTimeout(
      apiUrl,
      {
        method: 'PUT',
        headers: {
          ...makeGitHubHeaders(config.token),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      },
      12000,
    );
  };

  let currentSha = knownSha ?? null;
  if (!currentSha) {
    try {
      const latest = await fetchGitHubWorkbook(config);
      currentSha = latest.sha;
    } catch {
      // File may not exist yet; proceed without SHA
    }
  }

  let res = await attemptPut(currentSha);

  // Automatic 409 / 422 stale-SHA conflict retry
  if (res.status === 409 || res.status === 422) {
    const latest = await fetchGitHubWorkbook(config);
    currentSha = latest.sha;
    res = await attemptPut(currentSha);
  }

  if (res.status === 401) {
    throw new Error('GitHub Token 无效或已过期，请重新生成并粘贴');
  }
  if (res.status === 403) {
    throw new Error('GitHub Token 权限不足：请确保勾选该仓库的 Contents: Read and write');
  }
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { message?: string };
      if (errBody.message) detail = errBody.message;
    } catch {
      // ignore
    }
    throw new Error(`写入 GitHub 失败：${detail}`);
  }

  const okBody = (await res.json()) as { content?: { sha?: string } };
  return { sha: okBody.content?.sha ?? currentSha ?? '' };
}

export async function testGitHubConnection(
  config: GitHubSyncConfig,
): Promise<{
  ok: boolean;
  canWrite: boolean;
  remoteVersion: number | null;
  message: string;
}> {
  const repoUrl = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
  try {
    const repoRes = await fetchWithTimeout(repoUrl, {
      cache: 'no-store',
      headers: makeGitHubHeaders(config.token),
    });
    if (repoRes.status === 401) {
      return {
        ok: false,
        canWrite: false,
        remoteVersion: null,
        message: 'GitHub Token 无效或已过期',
      };
    }
    if (repoRes.status === 404) {
      return {
        ok: false,
        canWrite: false,
        remoteVersion: null,
        message: `未找到仓库 ${config.owner}/${config.repo}（如为私有仓库请先填入有效 Token）`,
      };
    }
    if (!repoRes.ok) {
      return {
        ok: false,
        canWrite: false,
        remoteVersion: null,
        message: `访问 GitHub 失败 (HTTP ${repoRes.status})`,
      };
    }

    const repoMeta = (await repoRes.json()) as {
      permissions?: { push?: boolean };
      private?: boolean;
    };
    const hasToken = Boolean(config.token.trim());
    const canWrite = hasToken && repoMeta.permissions?.push !== false;

    let remoteVersion: number | null = null;
    try {
      const fileRes = await fetchGitHubWorkbook(config);
      remoteVersion = fileRes.payload?.version ?? null;
    } catch {
      // File may not exist yet; will be created on first save
    }

    if (hasToken && !canWrite) {
      return {
        ok: false,
        canWrite: false,
        remoteVersion,
        message: 'Token 可以读取仓库，但缺少写入权限（请勾选 Contents: Read and write）',
      };
    }

    return {
      ok: true,
      canWrite,
      remoteVersion,
      message: canWrite
        ? `连接成功！已具备读写权限${remoteVersion ? `（云端当前版本 v${remoteVersion}）` : '（首次保存将自动创建数据文件）'}`
        : `只读连接成功${remoteVersion ? `（云端当前版本 v${remoteVersion}）` : ''}；填入 Token 即可开启自动保存到 GitHub`,
    };
  } catch (err) {
    return {
      ok: false,
      canWrite: false,
      remoteVersion: null,
      message:
        err instanceof Error && err.name === 'AbortError'
          ? '连接 GitHub 超时，请检查网络'
          : '无法连接 GitHub API，请检查网络环境',
    };
  }
}

export async function listGitHubHistory(
  config: GitHubSyncConfig,
): Promise<GitHubCommitHistoryEntry[]> {
  const url = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/commits?path=${encodeURIComponent(config.path)}&sha=${encodeURIComponent(config.branch)}&per_page=30`;
  const res = await fetchWithTimeout(url, {
    cache: 'no-store',
    headers: makeGitHubHeaders(config.token),
  });
  if (!res.ok) return [];
  const commits = (await res.json()) as Array<{
    sha: string;
    commit?: { message?: string; author?: { date?: string } };
  }>;
  if (!Array.isArray(commits)) return [];

  return commits.map((c, idx) => {
    const rawMsg = c.commit?.message?.split('\n')[0] || 'GitHub 云端记录';
    const verMatch = rawMsg.match(/\(v(\d+)\)\s*$/);
    const cleanSummary = rawMsg
      .replace(/^chore\(data\):\s*/i, '')
      .replace(/\s*\(v\d+\)\s*$/, '')
      .trim();
    return {
      id: idx + 1,
      version: verMatch ? Number(verMatch[1]) : Math.max(1, commits.length - idx),
      summary: cleanSummary || rawMsg,
      createdAt: c.commit?.author?.date || new Date().toISOString(),
      commitSha: c.sha,
    };
  });
}
