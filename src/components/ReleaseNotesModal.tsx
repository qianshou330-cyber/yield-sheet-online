import { useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles, Wrench, X, Zap } from 'lucide-react';
import {
  LATEST_RELEASE_NOTE,
  RELEASE_NOTES,
  type ReleaseNoteEntry,
} from '../../shared/releaseNotes.ts';

interface ReleaseNotesModalProps {
  theme?: 'classic' | 'obsidian';
  onTryObsidian?: () => void;
  onClose: () => void;
}

function ReleaseEntryBody({ entry }: { entry: ReleaseNoteEntry }) {
  return (
    <div className="release-sections">
      {entry.added.length > 0 && (
        <section className="release-group added">
          <div className="release-group-title">
            <Sparkles size={14} />
            <span>新增了什么</span>
          </div>
          <ul className="release-list">
            {entry.added.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </section>
      )}

      {entry.improved.length > 0 && (
        <section className="release-group improved">
          <div className="release-group-title">
            <Zap size={14} />
            <span>哪里更好用了</span>
          </div>
          <ul className="release-list">
            {entry.improved.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </section>
      )}

      {entry.fixed.length > 0 && (
        <section className="release-group fixed">
          <div className="release-group-title">
            <Wrench size={14} />
            <span>修好了什么问题</span>
          </div>
          <ul className="release-list">
            {entry.fixed.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function ReleaseNotesModal({
  theme = 'classic',
  onTryObsidian,
  onClose,
}: ReleaseNotesModalProps) {
  const [showPast, setShowPast] = useState(false);
  const latest = LATEST_RELEASE_NOTE;
  const pastReleases = RELEASE_NOTES.slice(1);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="release-notes-modal-title"
      onClick={onClose}
    >
      <div
        className="modal-card modal-card-wide release-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="release-modal-hero">
          <div className="release-modal-hero-top">
            <span className="release-version-pill">
              <Sparkles size={12} />
              <span>系统已升级至 {latest.version}</span>
            </span>
            <span className="release-date-tag">{latest.date}</span>
            <button
              type="button"
              className="release-close-btn"
              aria-label="关闭更新说明"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
          <h2 id="release-notes-modal-title" className="release-modal-title">
            {latest.title}
          </h2>
          <p className="release-modal-subtitle">
            你的所有历史表格与录入数据均已完整保留，以下是本次更新的新变化：
          </p>
        </div>

        <div className="modal-body release-modal-body">
          <ReleaseEntryBody entry={latest} />

          {pastReleases.length > 0 && (
            <div className="release-past-wrap">
              <button
                type="button"
                className="release-past-toggle"
                onClick={() => setShowPast((v) => !v)}
              >
                <span>{showPast ? '收起更早的更新记录' : `查看更早的更新记录（${pastReleases.length} 个版本）`}</span>
                {showPast ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>

              {showPast && (
                <div className="release-past-list">
                  {pastReleases.map((entry) => (
                    <div key={entry.appVersion} className="release-past-card">
                      <div className="release-past-head">
                        <strong>
                          {entry.version} · {entry.title}
                        </strong>
                        <span>{entry.date}</span>
                      </div>
                      <ReleaseEntryBody entry={entry} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <span className="release-footer-hint">
            关闭后可随时在右上角「设置 → 更新说明」重新查看
          </span>
          <div className="release-footer-actions">
            {theme === 'classic' && onTryObsidian && (
              <button
                type="button"
                id="release-try-obsidian-btn"
                className="btn-obsidian-try"
                onClick={() => {
                  onTryObsidian();
                  onClose();
                }}
              >
                <Sparkles size={14} />
                <span>立即体验黑曜石高定</span>
              </button>
            )}
            <button
              type="button"
              id="release-notes-ack-btn"
              className="btn-primary"
              onClick={onClose}
            >
              我知道了，开始使用
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
