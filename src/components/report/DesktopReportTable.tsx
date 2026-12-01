import { Fragment } from 'react';
import { CalendarDays } from 'lucide-react';
import type { ReportAnalytics } from '../../../shared/analytics.ts';
import type {
  ComputedTierSheet,
  NumberFormatMode,
  TableAlignMode,
} from '../../../shared/types.ts';
import {
  formatMoney,
  formatRate,
  formatSignedMoney,
  formatSignedRate,
} from '../../utils/format.ts';

interface DesktopReportTableProps {
  sheet: ComputedTierSheet;
  analytics: ReportAnalytics;
  numberFormat: NumberFormatMode;
  tableAlign: TableAlignMode;
  hideBlankRows: boolean;
}

export function DesktopReportTable({
  sheet,
  analytics,
  numberFormat,
  tableAlign,
  hideBlankRows,
}: DesktopReportTableProps) {
  const rows = hideBlankRows ? analytics.filledRows : sheet.rows;
  const sessionCount = sheet.meta.sessionCount;
  const sessionColSpan = (sessionCount - 1) * 4 + 3;
  const maxDailyProfit = Math.max(analytics.maxDailyProfit, 1);

  return (
    <section className="report-table-section" aria-label="逐日交易明细表">
      <div className="report-section-head" style={{ padding: '14px 18px 10px' }}>
        <div>
          <span className="report-kicker">DAILY EXECUTION LEDGER</span>
          <h3>逐日交易与复利结算明细</h3>
        </div>
        <span className="compare-sub-note tabular-nums">
          共展示 {rows.length} 天 · 累计执行 {analytics.totalOrders} 笔订单
        </span>
      </div>

      <div className={`report-table-wrap table-align-${tableAlign}`}>
        <table className="yield-table report-ledger-table">
          <thead>
            <tr className="header-group-row">
              <th className="th-base" rowSpan={2}>
                日期
              </th>
              <th className="th-base" rowSpan={2}>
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
                  <Fragment key={`${header}-rsub`}>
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
            {rows.length === 0 ? (
              <tr>
                <td colSpan={sessionColSpan + 5}>
                  <div className="report-empty-table-row">
                    {sheet.monthLabel} 暂无已录入行情数据，请返回编辑表格录入后即可生成当月专属战报。
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const barPct =
                  row.dailyTotalProfit !== null && row.dailyTotalProfit > 0
                    ? Math.max(5, Math.min(100, (row.dailyTotalProfit / maxDailyProfit) * 100))
                    : 0;

                return (
                  <tr
                    key={row.id}
                    className={row.rowType === 'weekend' ? 'row-weekend' : ''}
                  >
                  <td>
                    <div className="cell-inner cell-center report-date-cell">
                      <span>{row.dateLabel}</span>
                    </div>
                  </td>

                  <td>
                    <div className="cell-inner col-pos tabular-nums">
                      <span>{formatMoney(row.startPosition, numberFormat)}</span>
                    </div>
                  </td>

                  {row.rowType === 'weekend' ? (
                    <td colSpan={sessionColSpan}>
                      <div className="weekend-ribbon">
                        <span className="weekend-badge">
                          <CalendarDays size={11} />
                          <span>{sheet.meta.hasWeekendBonus ? '周末复利' : '周末理财'}</span>
                        </span>
                        {sheet.meta.hasWeekendBonus && (
                          <>
                            <span className="weekend-text">周末增值订单收益</span>
                            <span className="report-weekend-pill tabular-nums">
                              {row.weekendBonusRate === null
                                ? '—'
                                : row.weekendBonusLossComp
                                  ? `亏损补 ${formatRate(row.weekendBonusRate)}`
                                  : formatRate(row.weekendBonusRate)}
                            </span>
                            <span className="weekend-plus">+</span>
                          </>
                        )}
                        <span className="weekend-text">周末统一买入理财日收益</span>
                        <span className="report-weekend-pill tabular-nums">
                          {formatRate(row.weekendFinanceRate)}
                        </span>
                      </div>
                    </td>
                  ) : (
                    row.sessions.map((s, sIdx) => {
                      const isLast = sIdx === sessionCount - 1;
                      return (
                        <Fragment key={`${row.id}-rs-${sIdx}`}>
                          <td className="col-asset">
                            <div className="cell-inner cell-center">
                              {s.asset || <span className="empty-dash">—</span>}
                            </div>
                          </td>
                          <td className="col-rate">
                            <div className="cell-inner tabular-nums">
                              {s.rate === null ? (
                                <span className="empty-dash">—</span>
                              ) : s.isLossComp ? (
                                <span className="loss-pill">亏损补 {formatRate(s.rate)}</span>
                              ) : (
                                <span>{formatRate(s.rate)}</span>
                              )}
                            </div>
                          </td>
                          <td className="col-profit">
                            <div className="cell-inner tabular-nums">
                              {s.profit === null ? (
                                <span className="empty-dash">—</span>
                              ) : (
                                <span>{formatMoney(s.profit, numberFormat)}</span>
                              )}
                            </div>
                          </td>
                          {!isLast && (
                            <td className="col-pos">
                              <div className="cell-inner tabular-nums">
                                {s.positionAfter === null ? (
                                  <span className="empty-dash">—</span>
                                ) : (
                                  <span>{formatMoney(s.positionAfter, numberFormat)}</span>
                                )}
                              </div>
                            </td>
                          )}
                        </Fragment>
                      );
                    })
                  )}

                  {/* Daily Total Profit with subtle Inline Sparkbar */}
                  <td className="col-daily-profit sparkbar-td">
                    <div className="cell-inner sparkbar-cell tabular-nums">
                      {barPct > 0 && (
                        <span
                          className={`sparkbar-fill ${row.rowType === 'weekend' ? 'weekend' : ''}`}
                          style={{ width: `${barPct}%` }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="sparkbar-val">
                        {row.dailyTotalProfit === null
                          ? '—'
                          : formatMoney(row.dailyTotalProfit, numberFormat)}
                      </span>
                    </div>
                  </td>

                  {/* End of Day Position */}
                  <td className="col-final-pos">
                    <div className="cell-inner tabular-nums">
                      <span>{formatMoney(row.endPosition, numberFormat)}</span>
                    </div>
                  </td>

                  {/* Remarks */}
                  <td className="col-remark">
                    <div className="cell-inner cell-left">
                      {row.openingAdjustment !== 0 ||
                      row.closingAdjustment !== 0 ||
                      row.remark ? (
                        <div className="remark-content">
                          {row.openingAdjustment !== 0 && (
                            <span
                              className={`remark-badge tabular-nums ${
                                row.openingAdjustment > 0 ? 'plus' : 'minus'
                              }`}
                            >
                              期初 {formatSignedMoney(row.openingAdjustment, 'compact')}
                            </span>
                          )}
                          {row.closingAdjustment !== 0 && (
                            <span
                              className={`remark-badge tabular-nums ${
                                row.closingAdjustment > 0 ? 'plus' : 'minus'
                              }`}
                            >
                              期末 {formatSignedMoney(row.closingAdjustment, 'compact')}
                            </span>
                          )}
                          {row.remark && <span className="remark-text">{row.remark}</span>}
                        </div>
                      ) : (
                        <span className="empty-dash">—</span>
                      )}
                    </div>
                  </td>
                  </tr>
                );
              })
            )}
          </tbody>

          <tfoot>
            <tr className="report-total-row">
              <td colSpan={2}>
                <div className="cell-inner cell-center" style={{ fontWeight: 700 }}>
                  {sheet.monthLabel}合计汇总
                </div>
              </td>
              <td colSpan={sessionColSpan}>
                <div className="cell-inner cell-center tabular-nums" style={{ color: '#475569' }}>
                  已统计 {analytics.filledRows.length} 天（交易日 {analytics.tradingDays} 天 · 周末理财 {analytics.weekendDays} 天）· 共执行 {analytics.totalOrders} 笔 · 最高单日{' '}
                  {analytics.peakDay
                    ? `${analytics.peakDay.dateLabel} (${formatSignedMoney(analytics.peakDay.profit, numberFormat)})`
                    : '—'}
                </div>
              </td>
              <td className="col-daily-profit">
                <div className="cell-inner tabular-nums" style={{ fontSize: 13.5 }}>
                  {formatSignedMoney(sheet.summary.totalProfit, numberFormat)}
                </div>
              </td>
              <td className="col-final-pos">
                <div className="cell-inner tabular-nums" style={{ fontSize: 13.5 }}>
                  {formatMoney(sheet.summary.latestPosition, numberFormat)}
                </div>
              </td>
              <td>
                <div className="cell-inner cell-left tabular-nums" style={{ color: '#9a6d0e', fontWeight: 650 }}>
                  本金收益率 {formatSignedRate(sheet.summary.totalReturnRate)}
                </div>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
