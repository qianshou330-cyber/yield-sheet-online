import { useEffect, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import type { HistoryEntry } from '../../shared/types.ts';
import { api } from '../api/client.ts';
import { formatDateTimeShort } from '../utils/format.ts';

interface HistoryDrawerProps {
  currentVersion: number;
  onClose: () => void;
  onRestore: (historyId: number, version: number) => void;
}

export function HistoryDrawer({
  currentVersion,
  onClose,
  onRestore,
}: HistoryDrawerProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getHistory()
      .then((res) => {
        if (active) setEntries(res.entries);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentVersion]);

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-drawer-title"
      onClick={onClose}
    >
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="history-drawer-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={16} />
            <span>协同修改历史（最近 50 条）</span>
          </h2>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="关闭历史记录"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="drawer-list">
          {loading ? (
            <div className="form-hint" style={{ padding: 16 }}>
              加载历史记录中…
            </div>
          ) : entries.length === 0 ? (
            <div className="form-hint" style={{ padding: 16 }}>
              暂无修改记录
            </div>
          ) : (
            entries.map((entry) => {
              const isCurrent = entry.version === currentVersion;
              return (
                <div key={entry.id} className="history-item">
                  <div className="history-item-top">
                    <span className="history-ver tabular-nums">
                      v{entry.version} {isCurrent ? '· 当前' : ''}
                    </span>
                    <span className="history-time tabular-nums">
                      {formatDateTimeShort(entry.createdAt)}
                    </span>
                  </div>
                  <div className="history-summary">{entry.summary}</div>
                  {!isCurrent && (
                    <button
                      type="button"
                      className="history-restore-btn"
                      onClick={() => onRestore(entry.id, entry.version)}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <RotateCcw size={12} />
                        <span>恢复到此版本</span>
                      </span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
