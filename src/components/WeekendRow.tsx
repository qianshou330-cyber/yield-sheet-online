import { useEffect, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { ComputedRowResult } from '../../shared/types.ts';
import { formatRate, parseRateInput } from '../utils/format.ts';

interface WeekendRowCellProps {
  row: ComputedRowResult;
  colSpan: number;
  hasWeekendBonus: boolean;
  onUpdateWeekend: (patch: {
    weekendBonusRate?: number | null;
    weekendBonusLossComp?: boolean;
    weekendFinanceRate?: number | null;
  }) => void;
  onInvalidInput?: (raw: string) => void;
}

export function WeekendRowCell({
  row,
  colSpan,
  hasWeekendBonus,
  onUpdateWeekend,
  onInvalidInput,
}: WeekendRowCellProps) {
  const [editingField, setEditingField] = useState<'bonus' | 'finance' | null>(null);
  const [draft, setDraft] = useState('');
  const [lossCompDraft, setLossCompDraft] = useState(row.weekendBonusLossComp);
  const committedRef = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLossCompDraft(row.weekendBonusLossComp);
  }, [row.weekendBonusLossComp]);

  const startEdit = (field: 'bonus' | 'finance') => {
    committedRef.current = false;
    setEditingField(field);
    if (field === 'bonus') {
      setDraft(row.weekendBonusRate === null ? '' : String(row.weekendBonusRate));
      setLossCompDraft(row.weekendBonusLossComp);
    } else {
      setDraft(row.weekendFinanceRate === null ? '' : String(row.weekendFinanceRate));
    }
  };

  const commit = (shouldSave: boolean) => {
    if (committedRef.current) return;
    committedRef.current = true;
    const field = editingField;
    setEditingField(null);
    if (!shouldSave || !field) return;

    if (field === 'bonus') {
      const parsed = parseRateInput(draft, lossCompDraft);
      if (parsed.valid) {
        if (
          parsed.rate !== row.weekendBonusRate ||
          parsed.isLossComp !== row.weekendBonusLossComp
        ) {
          onUpdateWeekend({
            weekendBonusRate: parsed.rate,
            weekendBonusLossComp: parsed.isLossComp,
          });
        }
      } else {
        onInvalidInput?.(draft);
      }
    } else {
      const parsed = parseRateInput(draft, false);
      if (parsed.valid) {
        if (parsed.rate !== row.weekendFinanceRate) {
          onUpdateWeekend({ weekendFinanceRate: parsed.rate });
        }
      } else {
        onInvalidInput?.(draft);
      }
    }
  };

  return (
    <td colSpan={colSpan}>
      <div className="weekend-ribbon">
        <span className="weekend-badge">
          <CalendarDays size={12} />
          <span>{hasWeekendBonus ? '周末复利' : '周末理财'}</span>
        </span>

        {hasWeekendBonus && (
          <>
            <span className="weekend-text">周末增值订单收益</span>
            {editingField === 'bonus' ? (
              <div
                ref={wrapRef}
                className="inline-edit-wrap"
                style={{ width: 'auto' }}
                onBlur={(e) => {
                  if (!wrapRef.current?.contains(e.relatedTarget as Node | null)) {
                    commit(true);
                  }
                }}
              >
                <button
                  type="button"
                  className={`loss-comp-toggle-btn ${lossCompDraft ? 'active' : ''}`}
                  title="切换周末增值单是否为亏损补"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const next = !lossCompDraft;
                    setLossCompDraft(next);
                    if (next && !draft.trim()) setDraft('0.5');
                  }}
                >
                  补
                </button>
                <input
                  className="weekend-rate-input tabular-nums"
                  value={draft}
                  autoFocus
                  placeholder="0.65%"
                  aria-label={`${row.dateLabel} 周末增值单利率`}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commit(true);
                    if (e.key === 'Escape') commit(false);
                  }}
                />
              </div>
            ) : (
              <button
                type="button"
                className={`weekend-rate-chip tabular-nums ${row.weekendBonusRate === null ? 'empty' : ''}`}
                title="单击修改周末增值订单利率"
                onClick={() => startEdit('bonus')}
              >
                {row.weekendBonusRate === null
                  ? '点击填入%'
                  : row.weekendBonusLossComp
                    ? `亏损补 ${formatRate(row.weekendBonusRate)}`
                    : formatRate(row.weekendBonusRate)}
              </button>
            )}
            <span className="weekend-plus">+</span>
          </>
        )}

        <span className="weekend-text">周末统一买入理财日收益</span>
        {editingField === 'finance' ? (
          <input
            className="weekend-rate-input tabular-nums"
            value={draft}
            autoFocus
            placeholder="0.30%"
            aria-label={`${row.dateLabel} 周末理财利率`}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => commit(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit(true);
              if (e.key === 'Escape') commit(false);
            }}
          />
        ) : (
          <button
            type="button"
            className={`weekend-rate-chip tabular-nums ${row.weekendFinanceRate === null ? 'empty' : ''}`}
            title="单击修改周末理财利率"
            onClick={() => startEdit('finance')}
          >
            {row.weekendFinanceRate === null
              ? '点击填入%'
              : formatRate(row.weekendFinanceRate)}
          </button>
        )}
      </div>
    </td>
  );
}
