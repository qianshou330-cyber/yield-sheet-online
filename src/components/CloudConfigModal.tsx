import { useState } from 'react';
import { CheckCircle2, Cloud, CloudOff, Copy, RefreshCw, X } from 'lucide-react';
import {
  getBuildApiBase,
  getSavedCustomApiBase,
  normalizeApiBase,
  probeBackendHealth,
  setCustomApiBase,
  type StorageConnectionInfo,
} from '../api/client.ts';

interface CloudConfigModalProps {
  connection: StorageConnectionInfo;
  onClose: () => void;
  onConnected: () => void;
  onNotify: (msg: string) => void;
}

export function CloudConfigModal({
  connection,
  onClose,
  onConnected,
  onNotify,
}: CloudConfigModalProps) {
  const buildBase = getBuildApiBase();
  const [urlInput, setUrlInput] = useState(
    getSavedCustomApiBase() || connection.apiBase || buildBase || '',
  );
  const [testing, setTesting] = useState(false);
  const [probeMsg, setProbeMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const handleTest = async () => {
    const normalized = normalizeApiBase(urlInput);
    if (urlInput.trim() && !normalized) {
      setProbeMsg({ ok: false, text: '请输入有效的 http:// 或 https:// 后端地址' });
      return;
    }
    setTesting(true);
    setProbeMsg(null);
    const result = await probeBackendHealth(normalized);
    setTesting(false);
    if (result.ok && result.info) {
      const proto = result.info.realtime === 'ws' ? 'WebSocket 实时同步' : 'SSE 实时同步';
      setProbeMsg({
        ok: true,
        text: `连接成功！当前云端版本 v${result.info.version}（${proto}，${result.info.storage || 'SQLite'}）`,
      });
    } else {
      setProbeMsg({
        ok: false,
        text: `连接失败：${result.error || '无法访问 /api/health'}`,
      });
    }
  };

  const handleSaveAndReconnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeApiBase(urlInput);
    if (urlInput.trim() && !normalized) {
      setProbeMsg({ ok: false, text: '请输入有效的 http:// 或 https:// 后端地址' });
      return;
    }

    if (normalized) {
      setTesting(true);
      const result = await probeBackendHealth(normalized);
      setTesting(false);
      if (!result.ok) {
        setProbeMsg({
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
    if (!normalized) {
      onNotify('请先输入已部署的云端后端地址');
      return;
    }
    const shareUrl = `${window.location.origin}${window.location.pathname}?api=${encodeURIComponent(normalized)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      onNotify('已复制带云端地址的直连链接，任何人打开即自动连上同一云端数据库');
    } catch {
      onNotify('复制失败，请手动复制地址');
    }
  };

  const isCloud = connection.mode === 'server';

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
            {isCloud ? <Cloud size={17} color="#059669" /> : <CloudOff size={17} color="#d97706" />}
            <span>云端自动保存与多人同步设置</span>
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

        <form onSubmit={(e) => void handleSaveAndReconnect(e)}>
          <div className="modal-body">
            <div className={`cloud-status-banner ${isCloud ? 'ok' : 'warn'}`}>
              {isCloud ? (
                <>
                  <CheckCircle2 size={16} />
                  <div>
                    <strong>已连接云端数据库 · 自动持久保存</strong>
                    <p>
                      后端地址：{connection.apiBase || window.location.origin}（
                      {connection.realtime === 'ws' ? 'WebSocket 实时同步' : 'SSE 实时同步'} ·{' '}
                      {connection.storageLabel}）
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <CloudOff size={16} />
                  <div>
                    <strong>当前为「仅本机暂存」模式（未连接云端数据库）</strong>
                    <p>
                      GitHub Pages 是纯静态网页，数据只保存在当前浏览器的本地缓存中；换设备、微信重开或发给他人打开只会看到初始内置数据。接入下方免费云端后端后即可全员永久自动保存。
                    </p>
                  </div>
                </>
              )}
            </div>

            {connection.localWriteError && (
              <div className="cloud-status-banner error">
                <span>{connection.localWriteError}</span>
              </div>
            )}

            <div className="form-field">
              <label htmlFor="cloud-api-url-input">云端后端服务地址（Cloudflare Workers / Zeabur / 自有服务器）</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="cloud-api-url-input"
                  className="form-input"
                  value={urlInput}
                  placeholder="例如：https://yield-sheet-online.your-name.workers.dev"
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    setProbeMsg(null);
                  }}
                />
                <button
                  type="button"
                  className="btn-outline"
                  disabled={testing}
                  onClick={() => void handleTest()}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  <RefreshCw size={13} className={testing ? 'spin-icon' : ''} />
                  <span>{testing ? '检测中…' : '测试连通'}</span>
                </button>
              </div>
              {buildBase && (
                <div className="form-sub-note">
                  当前页面构建期默认云端地址：<code>{buildBase}</code>（留空可恢复使用默认地址）
                </div>
              )}
            </div>

            {probeMsg && (
              <div className={`cloud-probe-msg ${probeMsg.ok ? 'ok' : 'err'}`} role="status">
                {probeMsg.text}
              </div>
            )}

            <div className="cloud-guide-box">
              <div className="cloud-guide-title">1 分钟永久免费开通云端自动保存（推荐 Cloudflare Workers）</div>
              <ol className="cloud-guide-steps">
                <li>
                  登录 <strong>Cloudflare 控制台</strong> → Workers &amp; Pages → 导入 GitHub 仓库{' '}
                  <code>yield-sheet-online</code>，直接部署即可获得免费 HTTPS 后端（内置强一致 SQLite + WebSocket，永不休眠）。
                </li>
                <li>
                  打开部署好的 <code>https://yield-sheet-online.xxx.workers.dev</code> 即可免配置多人实时自动保存；
                </li>
                <li>
                  或将该地址填到 GitHub 仓库 <code>Settings → Actions → Variables</code> 的{' '}
                  <code>VITE_API_BASE</code> 并重跑 Pages，原 GitHub Pages 链接即可永久自动连云端。
                </li>
              </ol>
            </div>
          </div>

          <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
            <button
              type="button"
              className="btn-outline"
              onClick={() => void handleCopyDirectLink()}
            >
              <Copy size={13} />
              <span>复制直连链接</span>
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn-outline" onClick={onClose}>
                取消
              </button>
              <button type="submit" className="btn-primary" disabled={testing}>
                保存并连接
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
