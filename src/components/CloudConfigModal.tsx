import { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  flushGitHubSyncNow,
  getBuildApiBase,
  getSavedCustomApiBase,
  isSelfHostedServerOrigin,
  normalizeApiBase,
  probeBackendHealth,
  resetStorageDetection,
  setCustomApiBase,
  type StorageConnectionInfo,
} from '../api/client.ts';
import {
  readGitHubConfig,
  saveGitHubConfig,
  testGitHubConnection,
} from '../api/githubSync.ts';
import { copyTextToClipboard } from '../utils/clipboard.ts';

interface CloudConfigModalProps {
  connection: StorageConnectionInfo;
  onClose: () => void;
  onConnected: () => void;
  onNotify: (msg: string) => void;
}

type SyncTab = 'github' | 'server';

export function CloudConfigModal({
  connection,
  onClose,
  onConnected,
  onNotify,
}: CloudConfigModalProps) {
  const selfHosted = isSelfHostedServerOrigin();
  const [activeTab, setActiveTab] = useState<SyncTab>(
    connection.mode === 'server' || selfHosted ? 'server' : 'github',
  );

  // GitHub direct sync form state
  const initialGh = readGitHubConfig();
  const [ghEnabled, setGhEnabled] = useState(initialGh.enabled);
  const [ghRepoFull, setGhRepoFull] = useState(`${initialGh.owner}/${initialGh.repo}`);
  const [ghBranch, setGhBranch] = useState(initialGh.branch);
  const [ghPath, setGhPath] = useState(initialGh.path);
  const [ghToken, setGhToken] = useState(initialGh.token);
  const [showToken, setShowToken] = useState(false);
  const [ghTesting, setGhTesting] = useState(false);
  const [ghSyncing, setGhSyncing] = useState(false);
  const [ghProbeMsg, setGhProbeMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Custom server form state
  const buildBase = getBuildApiBase();
  const [urlInput, setUrlInput] = useState(
    getSavedCustomApiBase() || connection.apiBase || buildBase || '',
  );
  const [serverTesting, setServerTesting] = useState(false);
  const [serverProbeMsg, setServerProbeMsg] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const parseRepoFull = (raw: string): { owner: string; repo: string } | null => {
    const parts = raw
      .trim()
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/\.git$/i, '')
      .split('/')
      .filter(Boolean);
    if (parts.length < 2) return null;
    return { owner: parts[0], repo: parts[1] };
  };

  const buildCandidateGhConfig = () => {
    const parsed = parseRepoFull(ghRepoFull);
    if (!parsed) return null;
    return {
      enabled: ghEnabled,
      owner: parsed.owner,
      repo: parsed.repo,
      branch: ghBranch.trim() || 'main',
      path: ghPath.trim().replace(/^\/+/, '') || 'data/workbook.json',
      token: ghToken.trim(),
    };
  };

  const handleTestGitHub = async () => {
    const candidate = buildCandidateGhConfig();
    if (!candidate) {
      setGhProbeMsg({
        ok: false,
        text: '仓库格式应为 用户名/仓库名，例如 qianshou330-cyber/yield-sheet-online',
      });
      return;
    }
    setGhTesting(true);
    setGhProbeMsg(null);
    const res = await testGitHubConnection(candidate);
    setGhTesting(false);
    setGhProbeMsg({ ok: res.ok, text: res.message });
  };

  const handleSaveGitHub = async (e: React.FormEvent, pushLocalNow: boolean) => {
    e.preventDefault();
    const candidate = buildCandidateGhConfig();
    if (!candidate) {
      setGhProbeMsg({
        ok: false,
        text: '仓库格式应为 用户名/仓库名，例如 qianshou330-cyber/yield-sheet-online',
      });
      return;
    }

    if (candidate.enabled && candidate.token) {
      setGhTesting(true);
      const check = await testGitHubConnection(candidate);
      setGhTesting(false);
      if (!check.ok) {
        setGhProbeMsg({ ok: false, text: check.message });
        return;
      }
    }

    // Clear custom server override so GitHub direct sync takes effect
    setCustomApiBase('');
    saveGitHubConfig(candidate);
    resetStorageDetection();

    if (pushLocalNow && candidate.enabled && candidate.token) {
      setGhSyncing(true);
      const pushed = await flushGitHubSyncNow('同步当前表格数据至 GitHub 云端');
      setGhSyncing(false);
      if (!pushed.ok) {
        setGhProbeMsg({ ok: false, text: pushed.error || '上传失败，请重试' });
        return;
      }
      onNotify('已连接 GitHub 仓库并将当前最新数据写入云端！');
    }

    onConnected();
    onClose();
  };

  const handleTestServer = async () => {
    const normalized = normalizeApiBase(urlInput);
    if (urlInput.trim() && !normalized) {
      setServerProbeMsg({ ok: false, text: '请输入有效的 http:// 或 https:// 后端地址' });
      return;
    }
    setServerTesting(true);
    setServerProbeMsg(null);
    const result = await probeBackendHealth(normalized);
    setServerTesting(false);
    if (result.ok && result.info) {
      const proto = result.info.realtime === 'ws' ? '实时双向同步' : '实时同步';
      setServerProbeMsg({
        ok: true,
        text: `服务器连接正常！当前数据版本 v${result.info.version}（${proto}）`,
      });
    } else {
      setServerProbeMsg({
        ok: false,
        text: `连接失败：${result.error || '无法连接服务器'}`,
      });
    }
  };

  const handleSaveServer = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeApiBase(urlInput);
    if (urlInput.trim() && !normalized) {
      setServerProbeMsg({ ok: false, text: '请输入有效的 http:// 或 https:// 后端地址' });
      return;
    }

    if (normalized) {
      setServerTesting(true);
      const result = await probeBackendHealth(normalized);
      setServerTesting(false);
      if (!result.ok) {
        setServerProbeMsg({
          ok: false,
          text: `保存前连通检查失败：${result.error || '请确认服务已部署上线'}`,
        });
        return;
      }
    }

    setCustomApiBase(normalized);
    onConnected();
    onClose();
  };

  const handleCopyDirectLink = async () => {
    const normalized = normalizeApiBase(urlInput) || connection.apiBase;
    let shareUrl = `${window.location.origin}${window.location.pathname}`;
    if (normalized && normalized !== window.location.origin) {
      shareUrl += `?api=${encodeURIComponent(normalized)}`;
    } else if (!normalized && !selfHosted) {
      onNotify('请先输入已部署的服务器地址');
      return;
    }

    const copied = await copyTextToClipboard(shareUrl);
    if (copied) {
      onNotify('已复制实时协作链接，发给任何人打开即可自动同步最新数据');
    } else {
      onNotify('复制失败，请直接复制浏览器地址栏链接');
    }
  };

  const isGitHubWritable = connection.mode === 'github' && Boolean(connection.githubCanWrite);
  const isServer = connection.mode === 'server';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cloud-config-modal-title"
      onClick={onClose}
    >
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="cloud-config-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {isServer || isGitHubWritable ? (
              <Cloud size={17} color="#059669" />
            ) : (
              <CloudOff size={17} color="#d97706" />
            )}
            <span>{selfHosted ? '自有服务器实时同步状态' : '云端自动保存与同步设置'}</span>
          </h2>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="关闭"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {!selfHosted && (
          <div className="cloud-mode-tabs" role="tablist" aria-label="云端同步方式">
            <button
              type="button"
              role="tab"
              id="cloud-tab-server"
              aria-selected={activeTab === 'server'}
              className={`cloud-mode-tab ${activeTab === 'server' ? 'active' : ''}`}
              onClick={() => setActiveTab('server')}
            >
              <Cloud size={14} />
              <span>自有服务器实时同步</span>
            </button>
            <button
              type="button"
              role="tab"
              id="cloud-tab-github"
              aria-selected={activeTab === 'github'}
              className={`cloud-mode-tab ${activeTab === 'github' ? 'active' : ''}`}
              onClick={() => setActiveTab('github')}
            >
              <GitBranch size={14} />
              <span>GitHub 仓库直连</span>
            </button>
          </div>
        )}

        {activeTab === 'github' ? (
          <form onSubmit={(e) => void handleSaveGitHub(e, false)}>
            <div className="modal-body">
              <div
                className={`cloud-status-banner ${
                  isGitHubWritable ? 'ok' : connection.githubSyncError ? 'error' : 'warn'
                }`}
              >
                {isGitHubWritable ? (
                  <>
                    <CheckCircle2 size={16} />
                    <div>
                      <strong>已开启 GitHub 仓库自动保存（零服务器 · 永久有效）</strong>
                      <p>
                        数据直接存于 <code>{connection.githubRepo}</code> 的 <code>{ghPath}</code>；改完单元格自动保存上云，任何设备/微信打开原链接免登录即可看到最新数据。
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <GitBranch size={16} />
                    <div>
                      <strong>GitHub 云端直连：所有人免登录看最新数据，填入 1 次 Token 即可自动保存</strong>
                      <p>
                        无需注册 Cloudflare 或任何第三方服务器！只需在下方粘贴一次仅限本仓库读写权限的 GitHub Token（仅保存在你自己的浏览器本地），以后改格子自动存进仓库。
                      </p>
                    </div>
                  </>
                )}
              </div>

              {connection.githubSyncError && (
                <div className="cloud-status-banner error">
                  <span>最近一次同步失败：{connection.githubSyncError}</span>
                </div>
              )}

              <div className="form-field">
                <label htmlFor="gh-token-input" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span>GitHub Fine-grained Token（仅存在本机，不上传）</span>
                  <a
                    href="https://github.com/settings/personal-access-tokens/new"
                    target="_blank"
                    rel="noreferrer"
                    className="cloud-inline-link"
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    <span>去 GitHub 生成 Token</span>
                    <ExternalLink size={12} />
                  </a>
                </label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                    <input
                      id="gh-token-input"
                      type={showToken ? 'text' : 'password'}
                      className="form-input"
                      style={{ width: '100%', boxSizing: 'border-box', paddingRight: 36 }}
                      value={ghToken}
                      placeholder="粘贴 github_pat_... 或 ghp_...（留空为只读）"
                      onChange={(e) => {
                        setGhToken(e.target.value);
                        setGhProbeMsg(null);
                      }}
                    />
                    <button
                      type="button"
                      className="token-eye-btn"
                      aria-label={showToken ? '隐藏 Token' : '显示 Token'}
                      onClick={() => setShowToken((v) => !v)}
                    >
                      {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={ghTesting}
                    onClick={() => void handleTestGitHub()}
                    style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  >
                    <RefreshCw size={13} className={ghTesting ? 'spin-icon' : ''} />
                    <span>{ghTesting ? '检测中…' : '测试连通'}</span>
                  </button>
                </div>
              </div>

              <div className="gh-repo-grid">
                <div className="form-field" style={{ minWidth: 0 }}>
                  <label htmlFor="gh-repo-input">GitHub 仓库</label>
                  <input
                    id="gh-repo-input"
                    className="form-input"
                    value={ghRepoFull}
                    placeholder="owner/repo"
                    onChange={(e) => setGhRepoFull(e.target.value)}
                  />
                </div>
                <div className="form-field" style={{ minWidth: 0 }}>
                  <label htmlFor="gh-branch-input">分支</label>
                  <input
                    id="gh-branch-input"
                    className="form-input"
                    value={ghBranch}
                    placeholder="main"
                    onChange={(e) => setGhBranch(e.target.value)}
                  />
                </div>
                <div className="form-field" style={{ minWidth: 0 }}>
                  <label htmlFor="gh-path-input">数据文件路径</label>
                  <input
                    id="gh-path-input"
                    className="form-input"
                    value={ghPath}
                    placeholder="data/workbook.json"
                    onChange={(e) => setGhPath(e.target.value)}
                  />
                </div>
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={ghEnabled}
                  onChange={(e) => setGhEnabled(e.target.checked)}
                />
                <span>启用 GitHub 仓库云端同步（打开链接自动拉取最新数据）</span>
              </label>

              {ghProbeMsg && (
                <div className={`cloud-probe-msg ${ghProbeMsg.ok ? 'ok' : 'err'}`} role="status">
                  {ghProbeMsg.text}
                </div>
              )}

              <div className="cloud-guide-box">
                <div className="cloud-guide-title">30 秒生成最安全的专属 Token（只需做 1 次）</div>
                <ol className="cloud-guide-steps">
                  <li>
                    点击上方 <strong>「去 GitHub 生成 Token」</strong>，Token name 随便填（如 <code>yield-sheet</code>），Expiration 选 <code>No expiration</code> 或 1 年。
                  </li>
                  <li>
                    Repository access 选 <strong>Only select repositories</strong> → 只勾选{' '}
                    <code>yield-sheet-online</code>。
                  </li>
                  <li>
                    展开 <strong>Repository permissions</strong> → 将 <strong>Contents</strong> 设为{' '}
                    <code>Read and write</code> → 点底部 Generate token，复制粘贴到上方输入框即可！
                  </li>
                </ol>
              </div>
            </div>

            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn-outline"
                disabled={ghTesting || ghSyncing || !ghToken.trim()}
                onClick={(e) => void handleSaveGitHub(e, true)}
                title="保存配置并立即把当前页面里的数据上传写入 GitHub 仓库"
              >
                <UploadCloud size={14} />
                <span>{ghSyncing ? '上传中…' : '保存并立即上传当前数据'}</span>
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn-outline" onClick={onClose}>
                  取消
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={ghTesting || ghSyncing}
                >
                  保存配置
                </button>
              </div>
            </div>
          </form>
        ) : (
          <form onSubmit={(e) => void handleSaveServer(e)}>
            <div className="modal-body">
              <div className={`cloud-status-banner ${isServer ? 'ok' : 'warn'}`}>
                {isServer ? (
                  <>
                    <CheckCircle2 size={16} />
                    <div>
                      <strong>已直连你的服务器 · 全员实时同步保存</strong>
                      <p>
                        当前地址：{connection.apiBase || window.location.origin}。不同电脑、不同浏览器和手机打开同一网址即可实时同步最新数据，无需填任何密码或密钥。
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <Cloud size={16} />
                    <div>
                      <strong>连接自有服务器实时同步</strong>
                      <p>
                        填入你的服务器地址后，所有人打开链接即可实时同步同一份数据并持久保存。
                      </p>
                    </div>
                  </>
                )}
              </div>

              {(!selfHosted || Boolean(urlInput.trim())) && (
                <div className="form-field">
                  <label htmlFor="cloud-api-url-input">服务器地址（留空默认使用当前网址服务器）</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      id="cloud-api-url-input"
                      className="form-input"
                      value={urlInput}
                      placeholder={window.location.origin}
                      onChange={(e) => {
                        setUrlInput(e.target.value);
                        setServerProbeMsg(null);
                      }}
                    />
                    <button
                      type="button"
                      className="btn-outline"
                      disabled={serverTesting}
                      onClick={() => void handleTestServer()}
                      style={{ whiteSpace: 'nowrap' }}
                    >
                      <RefreshCw size={13} className={serverTesting ? 'spin-icon' : ''} />
                      <span>{serverTesting ? '检测中…' : '测试连通'}</span>
                    </button>
                  </div>
                  {buildBase && (
                    <div className="form-sub-note">
                      默认服务器地址：<code>{buildBase}</code>
                    </div>
                  )}
                </div>
              )}

              {selfHosted && !urlInput.trim() && (
                <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={serverTesting}
                    onClick={() => void handleTestServer()}
                  >
                    <RefreshCw size={13} className={serverTesting ? 'spin-icon' : ''} />
                    <span>{serverTesting ? '检测中…' : '立即检测服务器连通状态'}</span>
                  </button>
                </div>
              )}

              {serverProbeMsg && (
                <div
                  className={`cloud-probe-msg ${serverProbeMsg.ok ? 'ok' : 'err'}`}
                  role="status"
                >
                  {serverProbeMsg.text}
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn-outline"
                onClick={() => void handleCopyDirectLink()}
              >
                <Copy size={13} />
                <span>复制协作链接</span>
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn-outline" onClick={onClose}>
                  关闭
                </button>
                {(!selfHosted || Boolean(urlInput.trim())) && (
                  <button type="submit" className="btn-primary" disabled={serverTesting}>
                    保存并连接
                  </button>
                )}
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
