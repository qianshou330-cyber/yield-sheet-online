import { useState } from 'react';
import { X } from 'lucide-react';
import type { ComputedRowResult } from '../../shared/types.ts';

interface RemarkPopoverProps {
  row: ComputedRowResult;
  tierLabel: string;
  planName: string;
  onClose: () => void;
  onSave: (patch: {
    openingAdjustment: number;
    closingAdjustment: number;
    remark: string;
  }) => void;
}

export function RemarkPopover({
  row,
  tierLabel,
  planName,
  onClose,
  onSave,
}: RemarkPopoverProps) {
  const [openingText, setOpeningText] = useState(
    row.openingAdjustment ? String(row.openingAdjustment) : '',
  );
  const [closingText, setClosingText] = useState(
    row.closingAdjustment ? String(row.closingAdjustment) : '',
  );
  const [remark, setRemark] = useState(row.remark);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const openVal = openingText.trim() === '' ? 0 : Number(openingText.trim());
    const closeVal = closingText.trim() === '' ? 0 : Number(closingText.trim());
    if (!Number.isFinite(openVal) || !Number.isFinite(closeVal)) {
      setError('请输入有效数字（如 24000 或 -24000）');
      return;
    }
    onSave({
      openingAdjustment: Math.round(openVal * 100) / 100,
      closingAdjustment: Math.round(closeVal * 100) / 100,
      remark: remark.trim(),
    });
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="remark-modal-title"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="remark-modal-title">
            编辑 {row.dateLabel} 备注与资金变动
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

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-hint">
              当前作用于：<strong>{planName}</strong> · <strong>{tierLabel}</strong>（自动顺延重算后续全部日期仓位）
            </div>

            <div className="form-field">
              <label htmlFor="opening-adj-input">期初资金变动（计入当日起投仓位）</label>
              <input
                id="opening-adj-input"
                className="form-input tabular-nums"
                value={openingText}
                placeholder="例如：24000（增配/推荐奖励填正数）"
                onChange={(e) => {
                  setOpeningText(e.target.value);
                  setError('');
                }}
              />
              <span className="form-hint">如 11月1日 增配 +24000 或 增配+推荐奖励 +26200</span>
            </div>

            <div className="form-field">
              <label htmlFor="closing-adj-input">期末资金变动（计入当日收盘最新仓位）</label>
              <input
                id="closing-adj-input"
                className="form-input tabular-nums"
                value={closingText}
                placeholder="例如：-24000（收回增配填负数）"
                onChange={(e) => {
                  setClosingText(e.target.value);
                  setError('');
                }}
              />
              <span className="form-hint">当日各期收益结算后再加减此金额，如 11月6日 收回增配 -24000</span>
            </div>

            <div className="form-field">
              <label htmlFor="remark-text-input">备注说明</label>
              <input
                id="remark-text-input"
                className="form-input"
                value={remark}
                placeholder="例如：增配金额24000、收回增配金额24000"
                onChange={(e) => setRemark(e.target.value)}
              />
            </div>

            {error && (
              <div role="alert" style={{ color: '#b91c1c', fontSize: 12.5 }}>
                {error}
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn-outline" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn-primary">
              保存并重算
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
