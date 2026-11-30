import { useMemo, useState } from 'react';
import { CalendarPlus, X } from 'lucide-react';
import {
  buildMonthCalendarRows,
  formatMonthId,
  formatMonthLabel,
} from '../../shared/seedData.ts';
import type { MonthSheet, MonthStartMode } from '../../shared/types.ts';

interface AddMonthModalProps {
  existingMonths: MonthSheet[];
  activeMonthId: string;
  onClose: () => void;
  onCreate: (payload: {
    year: number;
    month: number;
    monthLabel?: string;
    startMode: MonthStartMode;
    carryoverFromMonthId?: string;
    includeLeverage: boolean;
    copyPlansFromMonthId?: string;
  }) => void;
}

function suggestNextYearMonth(months: MonthSheet[]): { year: number; month: number } {
  if (months.length === 0) return { year: 2026, month: 12 };
  const last = months[months.length - 1];
  if (last.month >= 12) {
    return { year: last.year + 1, month: 1 };
  }
  return { year: last.year, month: last.month + 1 };
}

export function AddMonthModal({
  existingMonths,
  activeMonthId,
  onClose,
  onCreate,
}: AddMonthModalProps) {
  const suggested = useMemo(() => suggestNextYearMonth(existingMonths), [existingMonths]);
  const [year, setYear] = useState(suggested.year);
  const [month, setMonth] = useState(suggested.month);
  const [customLabel, setCustomLabel] = useState('');
  const [startMode, setStartMode] = useState<MonthStartMode>('fresh');
  const [carryoverFromMonthId, setCarryoverFromMonthId] = useState(
    existingMonths[existingMonths.length - 1]?.id ?? activeMonthId,
  );
  const [includeLeverage, setIncludeLeverage] = useState(true);
  const [error, setError] = useState('');

  const targetId = formatMonthId(year, month);
  const alreadyExists = existingMonths.some((m) => m.id === targetId);

  const previewStats = useMemo(() => {
    const rows = buildMonthCalendarRows(year, month);
    const weekendCount = rows.filter((r) => r.rowType === 'weekend').length;
    return {
      totalDays: rows.length,
      weekendCount,
      tradingCount: rows.length - weekendCount,
      defaultLabel: formatMonthLabel(year, month),
    };
  }, [year, month]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (alreadyExists) {
      setError(`${year}年${month}月 表格已存在，请直接切换到该月份或选择其他月份`);
      return;
    }

    onCreate({
      year,
      month,
      monthLabel: customLabel.trim() || undefined,
      startMode,
      carryoverFromMonthId: startMode === 'carryover' ? carryoverFromMonthId : undefined,
      includeLeverage: startMode === 'fresh' ? includeLeverage : false,
      copyPlansFromMonthId: activeMonthId,
    });
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-month-modal-title"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="add-month-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <CalendarPlus size={16} />
            <span>新增独立月份收益表</span>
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
              新月份会拥有完全独立的日期行、收益统计、走势图与截图导出，绝不混入上月数据。
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="form-field">
                <label htmlFor="new-month-year">年份</label>
                <select
                  id="new-month-year"
                  className="form-input"
                  value={year}
                  onChange={(e) => {
                    setYear(Number(e.target.value));
                    setError('');
                  }}
                >
                  {[2025, 2026, 2027, 2028].map((y) => (
                    <option key={y} value={y}>
                      {y} 年
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="new-month-num">月份</label>
                <select
                  id="new-month-num"
                  className="form-input"
                  value={month}
                  onChange={(e) => {
                    setMonth(Number(e.target.value));
                    setError('');
                  }}
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                    <option key={m} value={m}>
                      {m} 月
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="month-calendar-preview tabular-nums">
              自动生成 <strong>{year}年{month}月</strong> 完整日历：共{' '}
              <strong>{previewStats.totalDays} 天</strong>（交易日 {previewStats.tradingCount} 天 ·
              自动标好周末理财日 {previewStats.weekendCount} 天）
            </div>

            <div className="form-field">
              <label htmlFor="new-month-label">显示名称（可选）</label>
              <input
                id="new-month-label"
                className="form-input"
                value={customLabel}
                placeholder={`留空自动命名为「${previewStats.defaultLabel}」`}
                onChange={(e) => setCustomLabel(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label>首日起投仓位口径</label>
              <div className="radio-stack">
                <label className="checkbox-row">
                  <input
                    type="radio"
                    name="monthStartMode"
                    checked={startMode === 'fresh'}
                    onChange={() => setStartMode('fresh')}
                  />
                  <span>
                    <strong>独立本金重新起算（推荐）</strong>：1 日按初始本金全新起投，独立核算当月收益
                  </span>
                </label>
                <label className="checkbox-row">
                  <input
                    type="radio"
                    name="monthStartMode"
                    checked={startMode === 'carryover'}
                    onChange={() => setStartMode('carryover')}
                  />
                  <span>
                    <strong>承接上月底仓位继续滚存</strong>：1 日起投仓位自动衔接指定月份期末仓位，但统计与截图仍仅限本月
                  </span>
                </label>
              </div>
            </div>

            {startMode === 'carryover' && existingMonths.length > 0 && (
              <div className="form-field">
                <label htmlFor="carryover-month-select">承接哪个月底的仓位</label>
                <select
                  id="carryover-month-select"
                  className="form-input"
                  value={carryoverFromMonthId}
                  onChange={(e) => setCarryoverFromMonthId(e.target.value)}
                >
                  {existingMonths.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.year}年{m.month}月（{m.monthLabel}）
                    </option>
                  ))}
                </select>
              </div>
            )}

            {startMode === 'fresh' && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={includeLeverage}
                  onChange={(e) => setIncludeLeverage(e.target.checked)}
                />
                <span>
                  沿用首日 2 倍增配 + 第 6 天收回增配与推荐奖励模板（{month}月1日增配，{month}月6日收回）
                </span>
              </label>
            )}

            {(error || alreadyExists) && (
              <div role="alert" style={{ color: '#b91c1c', fontSize: 12.5 }}>
                {error || `${year}年${month}月 表格已存在，请选择其他月份`}
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn-outline" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn-primary" disabled={alreadyExists}>
              创建并切换到 {previewStats.defaultLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
