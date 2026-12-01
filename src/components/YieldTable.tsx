import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, Plus, Repeat2, Trash2 } from 'lucide-react';
import {
  ASSET_SUGGESTIONS,
  type ComputedRowResult,
  type ComputedTierSheet,
  type NumberFormatMode,
  type RowType,
  type TableAlignMode,
} from '../../shared/types.ts';
import {
  formatMoney,
  formatSignedMoney,
  formatSignedPrincipalLabel,
} from '../utils/format.ts';
import { EditableRateCell, EditableTextCell } from './EditableCell.tsx';
import { RemarkPopover } from './RemarkPopover.tsx';
import { WeekendRowCell } from './WeekendRow.tsx';

interface YieldTableProps {
  sheet: ComputedTierSheet;
  planName: string;
  numberFormat: NumberFormatMode;
  tableAlign: TableAlignMode;
  compactRows: boolean;
  flashRow: {
    rowId: string;
    kind: 'local' | 'remote';
    nonce: number;
    scrollIntoView?: boolean;
  } | null;
  onPatchMarketRow: (
    rowId: string,
    patch: {
      dateLabel?: string;
      rowType?: RowType;
      sessionIndex?: number;
      asset?: string;
      rate?: number | null;
      isLossComp?: boolean;
      weekendBonusRate?: number | null;
      weekendBonusLossComp?: boolean;
      weekendFinanceRate?: number | null;
    },
  ) => void;
  onSaveRemark: (
    rowId: string,
    patch: { openingAdjustment: number; closingAdjustment: number; remark: string },
  ) => void;
  onAddRow: (rowType: RowType) => void;
  onDeleteRow: (rowId: string, dateLabel: string) => void;
  onInvalidInput?: (raw: string) => void;
}

export function YieldTable({
  sheet,
  planName,
  numberFormat,
  tableAlign,
  compactRows,
  flashRow,
  onPatchMarketRow,
  onSaveRemark,
  onAddRow,
  onDeleteRow,
  onInvalidInput,
}: YieldTableProps) {
  const [editingRemarkRow, setEditingRemarkRow] = useState<ComputedRowResult | null>(null);
  const [activeFlash, setActiveFlash] = useState<{
    rowId: string;
    kind: 'local' | 'remote';
  } | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  useEffect(() => {
    if (!flashRow) return;
    setActiveFlash({ rowId: flashRow.rowId, kind: flashRow.kind });
    if (flashRow.scrollIntoView && tableRef.current) {
      const targetRow = tableRef.current.querySelector<HTMLElement>(
        `tr[data-row-id="${CSS.escape(flashRow.rowId)}"]`,
      );
      targetRow?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const timer = window.setTimeout(
      () => setActiveFlash(null),
      flashRow.kind === 'remote' ? 1600 : 850,
    );
    return () => window.clearTimeout(timer);
  }, [flashRow]);

  const sessionCount = sheet.meta.sessionCount;
  // Total columns spanned by all session groups: (N-1)*4 + 3
  const sessionColSpan = (sessionCount - 1) * 4 + 3;
  const hasAnyFilledDay = sheet.summary.filledDays > 0;

  const handleCellNavigate = useCallback(
    (rowIdx: number, colIdx: number, dir: 'next' | 'prev' | 'down') => {
      const table = tableRef.current;
      if (!table) return;

      const activateCell = (cell: HTMLElement | null) => {
        if (!cell) return;
        window.requestAnimationFrame(() => {
          const trigger = cell.querySelector<HTMLElement>('[role="button"]');
          if (trigger) {
            trigger.click();
          }
        });
      };

      if (dir === 'down') {
        for (let r = rowIdx + 1; r < sheet.rows.length; r += 1) {
          const target = table.querySelector<HTMLElement>(
            `td[data-nav-row="${r}"][data-nav-col="${colIdx}"]`,
          );
          if (target) {
            activateCell(target);
            return;
          }
        }
        return;
      }

      const maxCol = sessionCount * 2;
      if (dir === 'next') {
        if (colIdx < maxCol) {
          const sameRow = table.querySelector<HTMLElement>(
            `td[data-nav-row="${rowIdx}"][data-nav-col="${colIdx + 1}"]`,
          );
          if (sameRow) {
            activateCell(sameRow);
            return;
          }
        }
        // Wrap to first trading session asset cell (col 1) on the next available trading row
        for (let r = rowIdx + 1; r < sheet.rows.length; r += 1) {
          const nextRowFirst =
            table.querySelector<HTMLElement>(`td[data-nav-row="${r}"][data-nav-col="1"]`) ??
            table.querySelector<HTMLElement>(`td[data-nav-row="${r}"][data-nav-col="0"]`);
          if (nextRowFirst) {
            activateCell(nextRowFirst);
            return;
          }
        }
        return;
      }

      // dir === 'prev'
      if (colIdx > 0) {
        const sameRowPrev = table.querySelector<HTMLElement>(
          `td[data-nav-row="${rowIdx}"][data-nav-col="${colIdx - 1}"]`,
        );
        if (sameRowPrev) {
          activateCell(sameRowPrev);
          return;
        }
      }
      for (let r = rowIdx - 1; r >= 0; r -= 1) {
        const prevRowLast =
          table.querySelector<HTMLElement>(`td[data-nav-row="${r}"][data-nav-col="${maxCol}"]`) ??
          table.querySelector<HTMLElement>(`td[data-nav-row="${r}"][data-nav-col="0"]`);
        if (prevRowLast) {
          activateCell(prevRowLast);
          return;
        }
      }
    },
    [sheet.rows.length, sessionCount],
  );

  return (
    <>
      <datalist id="asset-suggestions">
        {ASSET_SUGGESTIONS.map((item) => (
          <option key={item} value={item} />
        ))}
      </datalist>

      <div
        className={`table-scroll-container table-align-${tableAlign} ${compactRows ? 'compact-rows' : ''}`}
      >
        <table ref={tableRef} className="yield-table" aria-label={sheet.title}>
          <thead>
            <tr className="header-group-row">
              <th className="th-base sticky-col-date" rowSpan={2}>
                日期
              </th>
              <th className="th-base sticky-col-start" rowSpan={2}>
                起投仓位
              </th>
              {sheet.meta.sessionHeaders.map((header, idx) => {
                const isLast = idx === sessionCount - 1;
                return (
                  <th
                    key={header}
                    className={`th-s${idx}`}
                    colSpan={isLast ? 3 : 4}
                  >
                    {header}
                  </th>
                );
              })}
              <th className="th-summary" colSpan={2}>
                当日汇总
              </th>
              <th className="th-remark" rowSpan={2}>
                备注 / 资金变动
              </th>
            </tr>

            <tr className="header-sub-row">
              {sheet.meta.sessionHeaders.map((header, idx) => {
                const isLast = idx === sessionCount - 1;
                return (
                  <Fragment key={`${header}-sub`}>
                    <th className={`sub-s${idx}`}>品种</th>
                    <th className={`sub-s${idx}`}>涨幅</th>
                    <th className={`sub-s${idx}`}>收益</th>
                    {!isLast && <th className={`sub-s${idx}`}>最新仓位</th>}
                  </Fragment>
                );
              })}
              <th className="sub-summary">当天总收益</th>
              <th className="sub-summary">最新仓位</th>
            </tr>
          </thead>

          <tbody>
            {sheet.rows.map((row, rowIdx) => {
              const isFlashing = activeFlash?.rowId === row.id;
              const flashClass = isFlashing
                ? activeFlash.kind === 'remote'
                  ? 'row-flash-remote'
                  : 'row-flash-local'
                : '';
              const isBlankForExport = hasAnyFilledDay && !row.hasAnyData;

              return (
                <tr
                  key={row.id}
                  data-row-id={row.id}
                  className={`${row.rowType === 'weekend' ? 'row-weekend' : ''} ${isBlankForExport ? 'row-blank' : ''} ${flashClass}`}
                >
                  {/* Sticky Date Cell */}
                  <td className="sticky-col-date" data-nav-row={rowIdx} data-nav-col={0}>
                    <div className="cell-inner date-cell-inner">
                      <EditableTextCell
                        value={row.dateLabel}
                        align={tableAlign === 'center' ? 'center' : 'left'}
                        placeholder="日期"
                        className="date-inline-cell"
                        ariaLabel={`编辑日期 ${row.dateLabel}`}
                        onNavigate={(dir) => handleCellNavigate(rowIdx, 0, dir)}
                        onCommit={(nextVal) => {
                          if (nextVal) {
                            onPatchMarketRow(row.id, { dateLabel: nextVal });
                          }
                        }}
                      />
                      <span className="date-row-actions hide-on-export">
                        <button
                          type="button"
                          className="row-mini-btn"
                          title={
                            row.rowType === 'weekend'
                              ? '切换为正常交易日'
                              : '切换为周末理财日'
                          }
                          aria-label={`切换${row.dateLabel}行类型`}
                          onClick={() =>
                            onPatchMarketRow(row.id, {
                              rowType: row.rowType === 'weekend' ? 'trading' : 'weekend',
                            })
                          }
                        >
                          <Repeat2 size={12} />
                        </button>
                        {sheet.rows.length > 1 && (
                          <button
                            type="button"
                            className="row-mini-btn danger"
                            title="删除该日期行"
                            aria-label={`删除${row.dateLabel}`}
                            onClick={() => onDeleteRow(row.id, row.dateLabel)}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </span>
                    </div>
                  </td>

                  {/* Sticky Start Position */}
                  <td className="sticky-col-start">
                    <div className="cell-inner col-pos tabular-nums">
                      <span>{formatMoney(row.startPosition, numberFormat)}</span>
                    </div>
                  </td>

                  {/* Trading Sessions OR Merged Weekend Ribbon */}
                  {row.rowType === 'weekend' ? (
                    <WeekendRowCell
                      row={row}
                      colSpan={sessionColSpan}
                      hasWeekendBonus={sheet.meta.hasWeekendBonus}
                      onUpdateWeekend={(patch) => onPatchMarketRow(row.id, patch)}
                      onInvalidInput={onInvalidInput}
                    />
                  ) : (
                    row.sessions.map((session, sIdx) => {
                      const isLast = sIdx === sessionCount - 1;
                      const assetCol = 1 + sIdx * 2;
                      const rateCol = 2 + sIdx * 2;
                      return (
                        <Fragment key={`${row.id}-s-${sIdx}`}>
                          <td className="col-asset" data-nav-row={rowIdx} data-nav-col={assetCol}>
                            <EditableTextCell
                              value={session.asset}
                              placeholder="品种"
                              listId="asset-suggestions"
                              ariaLabel={`${row.dateLabel} 第${sIdx + 1}期品种`}
                              onNavigate={(dir) => handleCellNavigate(rowIdx, assetCol, dir)}
                              onCommit={(nextAsset) =>
                                onPatchMarketRow(row.id, {
                                  sessionIndex: sIdx,
                                  asset: nextAsset,
                                })
                              }
                            />
                          </td>
                          <td className="col-rate" data-nav-row={rowIdx} data-nav-col={rateCol}>
                            <EditableRateCell
                              rate={session.rate}
                              isLossComp={session.isLossComp}
                              ariaLabel={`${row.dateLabel} 第${sIdx + 1}期涨幅`}
                              onInvalidInput={onInvalidInput}
                              onNavigate={(dir) => handleCellNavigate(rowIdx, rateCol, dir)}
                              onCommit={(nextRate, nextLossComp) =>
                                onPatchMarketRow(row.id, {
                                  sessionIndex: sIdx,
                                  rate: nextRate,
                                  isLossComp: nextLossComp,
                                })
                              }
                            />
                          </td>
                          <td className="col-profit">
                            <div className="cell-inner tabular-nums">
                              {session.profit === null ? (
                                <span className="empty-dash">—</span>
                              ) : (
                                <span>{formatMoney(session.profit, numberFormat)}</span>
                              )}
                            </div>
                          </td>
                          {!isLast && (
                            <td className="col-pos">
                              <div className="cell-inner tabular-nums">
                                {session.positionAfter === null ? (
                                  <span className="empty-dash">—</span>
                                ) : (
                                  <span>
                                    {formatMoney(session.positionAfter, numberFormat)}
                                  </span>
                                )}
                              </div>
                            </td>
                          )}
                        </Fragment>
                      );
                    })
                  )}

                  {/* Daily Total Profit */}
                  <td className="col-daily-profit">
                    <div className="cell-inner tabular-nums">
                      {row.dailyTotalProfit === null ? (
                        <span className="empty-dash">—</span>
                      ) : (
                        <span>{formatMoney(row.dailyTotalProfit, numberFormat)}</span>
                      )}
                    </div>
                  </td>

                  {/* End of Day Position */}
                  <td className="col-final-pos">
                    <div className="cell-inner tabular-nums">
                      <span>{formatMoney(row.endPosition, numberFormat)}</span>
                    </div>
                  </td>

                  {/* Remark & Capital Adjustments */}
                  <td className="col-remark">
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={`编辑${row.dateLabel}备注和资金变动`}
                      className="cell-inner cell-left cell-editable"
                      onClick={() => setEditingRemarkRow(row)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setEditingRemarkRow(row);
                        }
                      }}
                    >
                      {row.openingAdjustment !== 0 ||
                      row.closingAdjustment !== 0 ||
                      row.remark ? (
                        <div className="remark-content" title={row.remark || '点击编辑备注与资金变动'}>
                          {row.openingAdjustment !== 0 && (
                            <span
                              className={`remark-badge tabular-nums ${
                                row.openingAdjustment > 0 ? 'plus' : 'minus'
                              }`}
                            >
                              期初 {formatSignedPrincipalLabel(row.openingAdjustment)}
                            </span>
                          )}
                          {row.closingAdjustment !== 0 && (
                            <span
                              className={`remark-badge tabular-nums ${
                                row.closingAdjustment > 0 ? 'plus' : 'minus'
                              }`}
                            >
                              期末 {formatSignedPrincipalLabel(row.closingAdjustment)}
                            </span>
                          )}
                          {row.remark && <span className="remark-text">{row.remark}</span>}
                        </div>
                      ) : (
                        <span className="empty-hint">点击添加备注 / 增配收回</span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <footer className="table-footer-bar">
        <div className="footer-actions hide-on-export">
          <button
            type="button"
            id="add-trading-row-btn"
            className="btn-outline"
            onClick={() => onAddRow('trading')}
          >
            <Plus size={14} />
            <span>新增交易日行</span>
          </button>
          <button
            type="button"
            id="add-weekend-row-btn"
            className="btn-outline"
            onClick={() => onAddRow('weekend')}
          >
            <CalendarDays size={14} />
            <span>新增周末理财行</span>
          </button>
        </div>

        <div className="footer-note tabular-nums">
          {sheet.monthLabel}累计收益{' '}
          <strong style={{ color: '#047857' }}>
            {formatSignedMoney(sheet.summary.totalProfit, numberFormat)}
          </strong>{' '}
          · 最新仓位{' '}
          <strong style={{ color: '#0f172a' }}>
            {formatMoney(sheet.summary.latestPosition, numberFormat)}
          </strong>{' '}
          · 提示：涨幅列可直接输入 <code>0.76</code> 或 <code>亏损补0.5%</code>
        </div>
      </footer>

      {editingRemarkRow && (
        <RemarkPopover
          row={editingRemarkRow}
          tierLabel={sheet.meta.label}
          planName={planName}
          onClose={() => setEditingRemarkRow(null)}
          onSave={(patch) => onSaveRemark(editingRemarkRow.id, patch)}
        />
      )}
    </>
  );
}
