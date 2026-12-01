import { CalendarDays, ShieldCheck } from 'lucide-react';
import type { ReportAnalytics } from '../../../shared/analytics.ts';
import type { ComputedTierSheet, NumberFormatMode } from '../../../shared/types.ts';
import {
  formatMoney,
  formatRate,
  formatSignedMoney,
  formatSignedPrincipalLabel,
  formatSignedRate,
} from '../../utils/format.ts';
import { CumulativeProfitChart } from './PerformanceCharts.tsx';
import { TierComparisonStrip } from './TierComparisonStrip.tsx';

interface MobilePosterViewProps {
  sheet: ComputedTierSheet;
  analytics: ReportAnalytics;
  numberFormat: NumberFormatMode;
  showCharts: boolean;
  showComparison: boolean;
  hideBlankRows: boolean;
}

export function MobilePosterView({
  sheet,
  analytics,
  numberFormat,
  showCharts,
  showComparison,
  hideBlankRows,
}: MobilePosterViewProps) {
  const rows = hideBlankRows ? analytics.filledRows : sheet.rows;
  const maxDailyProfit = Math.max(analytics.maxDailyProfit, 1);

  return (
    <div className="mobile-poster-canvas">
      {/* Executive Platinum Masthead */}
      <header className="report-masthead mobile">
        <div className="masthead-top-meta">
          <span className="masthead-pill">
            <ShieldCheck size={12} />
            <span>月度实盘收益战报</span>
          </span>
          <span className="masthead-period tabular-nums">{analytics.periodLabel}</span>
        </div>
        <h2 className="masthead-title mobile">{sheet.title}</h2>

        <div className="poster-hero-metrics tabular-nums">
          <div className="poster-hero-main">
            <span className="poster-hero-label">累计总收益</span>
            <strong className="poster-hero-profit">
              {formatSignedMoney(sheet.summary.totalProfit, numberFormat)}
            </strong>
          </div>
          <div className="poster-hero-divider" />
          <div className="poster-hero-side">
            <div>
              <span className="poster-hero-label">最新仓位</span>
              <strong>{formatMoney(sheet.summary.latestPosition, numberFormat)}</strong>
            </div>
            <div>
              <span className="poster-hero-label">本金收益率</span>
              <strong className="gold">{formatSignedRate(sheet.summary.totalReturnRate)}</strong>
            </div>
          </div>
        </div>
      </header>

      <div className="poster-body">
        {/* Compact 4-metric Platinum Bar */}
        <div className="poster-kpi-grid tabular-nums">
          <div className="poster-kpi-box">
            <span>初始本金</span>
            <strong>{formatMoney(sheet.summary.basePrincipal, numberFormat)}</strong>
          </div>
          <div className="poster-kpi-box">
            <span>日均收益</span>
            <strong className="profit">
              {formatSignedMoney(sheet.summary.avgDailyProfit, numberFormat)}
            </strong>
          </div>
          <div className="poster-kpi-box">
            <span>正向收益天数</span>
            <strong>
              {analytics.positiveDays} / {analytics.filledRows.length} 天
            </strong>
          </div>
          <div className="poster-kpi-box">
            <span>累计执行订单</span>
            <strong>{analytics.totalOrders} 笔</strong>
          </div>
        </div>

        {/* Cumulative Profit Curve */}
        {showCharts && (
          <CumulativeProfitChart
            analytics={analytics}
            numberFormat={numberFormat}
            compact
          />
        )}

        {/* Top Traded Assets Strip */}
        {showCharts && analytics.assetStats.length > 0 && (
          <div className="poster-assets-card">
            <span className="poster-assets-title">主力交易品种</span>
            <div className="asset-mix-row" style={{ marginTop: 0 }}>
              {analytics.assetStats.slice(0, 6).map((item) => (
                <span key={item.asset} className="asset-mix-chip tabular-nums">
                  <strong>{item.asset}</strong>
                  <span>{item.count}笔</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Same-principal 3-tier comparison */}
        {showComparison && (
          <TierComparisonStrip
            basePrincipal={sheet.summary.basePrincipal}
            items={analytics.tierComparisons}
            numberFormat={numberFormat}
            vertical
          />
        )}

        {/* Scannable Mobile Daily Execution Ledger */}
        <section className="poster-ledger-card">
          <div className="report-section-head">
            <div>
              <span className="report-kicker">DAILY RECORD</span>
              <h3>逐日收益明细（微信竖屏高清直览）</h3>
            </div>
            <span className="compare-sub-note tabular-nums">
              {rows.length} 天记录
            </span>
          </div>

          <div className="poster-ledger-list">
            {rows.length === 0 ? (
              <div className="report-empty-table-row">
                {sheet.monthLabel} 暂无已录入行情数据，请先返回编辑表格录入。
              </div>
            ) : (
              rows.map((row) => {
                const barPct =
                  row.dailyTotalProfit !== null && row.dailyTotalProfit > 0
                    ? Math.max(6, Math.min(100, (row.dailyTotalProfit / maxDailyProfit) * 100))
                    : 0;

                return (
                  <div
                    key={row.id}
                    className={`poster-day-row ${row.rowType === 'weekend' ? 'weekend' : ''}`}
                  >
                  <div className="poster-day-left">
                    <span className="poster-day-date tabular-nums">{row.dateLabel}</span>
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
                  </div>

                  <div className="poster-day-mid">
                    {row.rowType === 'weekend' ? (
                      <span className="poster-weekend-summary">
                        <CalendarDays size={12} />
                        <span>
                          {sheet.meta.hasWeekendBonus
                            ? `周末增值 ${row.weekendBonusLossComp ? '亏补' : ''}${formatRate(row.weekendBonusRate)} + 理财 ${formatRate(row.weekendFinanceRate)}`
                            : `周末理财 ${formatRate(row.weekendFinanceRate)}`}
                        </span>
                      </span>
                    ) : (
                      <div className="poster-order-chips">
                        {row.sessions.map((s, idx) =>
                          s.rate === null ? null : (
                            <span
                              key={idx}
                              className={`poster-order-chip tabular-nums ${s.isLossComp ? 'loss-comp' : ''}`}
                            >
                              <span>{s.asset || `第${idx + 1}期`}</span>
                              <strong>
                                {s.isLossComp ? `补${formatRate(s.rate)}` : formatRate(s.rate)}
                              </strong>
                            </span>
                          ),
                        )}
                      </div>
                    )}
                  </div>

                  <div className="poster-day-right tabular-nums">
                    <div className="poster-day-profit-box">
                      {barPct > 0 && (
                        <span
                          className={`sparkbar-fill ${row.rowType === 'weekend' ? 'weekend' : ''}`}
                          style={{ width: `${barPct}%` }}
                        />
                      )}
                      <strong className="poster-day-profit">
                        {row.dailyTotalProfit === null
                          ? '—'
                          : formatSignedMoney(row.dailyTotalProfit, numberFormat)}
                      </strong>
                    </div>
                    <span className="poster-day-pos">
                      仓位 {formatMoney(row.endPosition, numberFormat)}
                    </span>
                  </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Institutional Footer */}
      <footer className="report-paper-footer">
        <span>统计周期：{analytics.periodLabel} · 计息口径：日内顺序复利</span>
        <span>注：以上为阶段性历史交易记录汇总，仅供复盘与交流参考。</span>
      </footer>
    </div>
  );
}
