import { ShieldCheck } from 'lucide-react';
import type { ReportAnalytics } from '../../../shared/analytics.ts';
import type {
  ComputedTierSheet,
  MonthSheet,
  NumberFormatMode,
  PrincipalPlan,
  TableAlignMode,
  WorkbookState,
} from '../../../shared/types.ts';
import {
  formatMoney,
  formatPrincipalLabel,
  formatSignedMoney,
  formatSignedRate,
} from '../../utils/format.ts';
import { DesktopReportTable } from './DesktopReportTable.tsx';
import { MobilePosterView } from './MobilePosterView.tsx';
import { ObsidianReportHero } from './ObsidianReportHero.tsx';
import { CumulativeProfitChart, DailyCadenceChart } from './PerformanceCharts.tsx';
import { TierComparisonStrip } from './TierComparisonStrip.tsx';

export type ReportLayoutMode = 'desktop' | 'mobile';
export type AppTheme = 'classic' | 'obsidian';

export interface ReportDocumentProps {
  workbook: WorkbookState;
  month: MonthSheet;
  plan: PrincipalPlan;
  sheet: ComputedTierSheet;
  analytics: ReportAnalytics;
  layoutMode: ReportLayoutMode;
  theme: AppTheme;
  numberFormat: NumberFormatMode;
  tableAlign: TableAlignMode;
  showCharts: boolean;
  showComparison: boolean;
  hideBlankRows: boolean;
}

export function resolveDataCutoffLabel(month: MonthSheet, analytics: ReportAnalytics): string {
  const lastFilled = analytics.filledRows[analytics.filledRows.length - 1];
  if (lastFilled?.dateLabel) {
    return `${month.year}年${lastFilled.dateLabel}`;
  }
  return `${month.year}年${month.month}月`;
}

export function ReportDocument({
  workbook,
  month,
  plan,
  sheet,
  analytics,
  layoutMode,
  theme,
  numberFormat,
  tableAlign,
  showCharts,
  showComparison,
  hideBlankRows,
}: ReportDocumentProps) {
  const cutoffLabel = resolveDataCutoffLabel(month, analytics);

  if (layoutMode === 'mobile') {
    return (
      <>
        <MobilePosterView
          sheet={sheet}
          analytics={analytics}
          numberFormat={numberFormat}
          showCharts={showCharts}
          showComparison={showComparison}
          hideBlankRows={hideBlankRows}
        />
        <div className="report-brand-signoff tabular-nums">
          <span>
            <strong>Allin 贵金属</strong> · 数据截至 {cutoffLabel}
          </span>
          <span>
            {plan.name} · {sheet.meta.shortLabel}
          </span>
        </div>
      </>
    );
  }

  return (
    <div className="desktop-report-canvas">
      {/* Masthead: Obsidian Reference Split Hero OR Classic Platinum Navy Masthead */}
      {theme === 'obsidian' ? (
        <ObsidianReportHero
          month={month}
          plan={plan}
          sheet={sheet}
          analytics={analytics}
          numberFormat={numberFormat}
        />
      ) : (
        <header className="report-masthead">
          <div className="masthead-left">
            <div className="masthead-top-meta">
              <span className="masthead-pill">
                <ShieldCheck size={13} />
                <span>PLATINUM PERFORMANCE REPORT · 阶段业绩月报</span>
              </span>
              <span className="masthead-period tabular-nums">
                统计周期：{analytics.periodLabel}
              </span>
            </div>
            <h2 className="masthead-title">{sheet.title}</h2>
          </div>

          <div className="masthead-highlight tabular-nums">
            <div className="masthead-stat">
              <span className="masthead-stat-label">累计总收益</span>
              <strong className="masthead-stat-profit">
                {formatSignedMoney(sheet.summary.totalProfit, numberFormat)}
              </strong>
            </div>
            <div className="masthead-stat-divider" />
            <div className="masthead-stat">
              <span className="masthead-stat-label">累计本金收益率</span>
              <strong className="masthead-stat-gold">
                {formatSignedRate(sheet.summary.totalReturnRate)}
              </strong>
            </div>
          </div>
        </header>
      )}

      {/* 4-Card Executive KPI Bar */}
      <section className="report-kpi-grid tabular-nums" aria-label="核心业绩概览">
        <div className="report-kpi-card">
          <span className="rk-label">初始本金 → 最新仓位</span>
          <div className="rk-value">
            <span className="rk-sub-num">
              {formatPrincipalLabel(sheet.summary.basePrincipal)}
            </span>
            <span className="rk-arrow">→</span>
            <strong>{formatMoney(sheet.summary.latestPosition, numberFormat)}</strong>
          </div>
          <span className="rk-desc">
            期初起投仓位 {formatMoney(sheet.summary.initialStartPosition, numberFormat)}
          </span>
        </div>

        <div className="report-kpi-card">
          <span className="rk-label">累计净收益 / 日均收益</span>
          <div className="rk-value profit">
            <strong>{formatSignedMoney(sheet.summary.totalProfit, numberFormat)}</strong>
          </div>
          <span className="rk-desc">
            日均收益 {formatSignedMoney(sheet.summary.avgDailyProfit, numberFormat)} / 天
          </span>
        </div>

        <div className="report-kpi-card">
          <span className="rk-label">单日表现稳定性</span>
          <div className="rk-value">
            <strong>
              {analytics.positiveDays} / {analytics.filledRows.length} 天
            </strong>
            <span className="rk-pill">正收益 {analytics.positiveDayRatio}%</span>
          </div>
          <span className="rk-desc">
            最高单日{' '}
            {analytics.peakDay
              ? `${analytics.peakDay.dateLabel} (${formatSignedMoney(analytics.peakDay.profit, numberFormat)})`
              : '—'}
          </span>
        </div>

        <div className="report-kpi-card">
          <span className="rk-label">高频复利执行力</span>
          <div className="rk-value">
            <strong>{analytics.totalOrders} 笔</strong>
            <span className="rk-pill gold">{sheet.meta.badge}</span>
          </div>
          <span className="rk-desc">
            交易日 {analytics.tradingDays} 天 · 周末理财 {analytics.weekendDays} 天
          </span>
        </div>
      </section>

      {/* Dual Custom SVG Performance Charts */}
      {showCharts && (
        <section className="report-charts-grid">
          <CumulativeProfitChart analytics={analytics} numberFormat={numberFormat} />
          <DailyCadenceChart analytics={analytics} numberFormat={numberFormat} />
        </section>
      )}

      {/* Same-Principal 3-Tier Benchmark */}
      {showComparison && (
        <div className="report-section-pad">
          <TierComparisonStrip
            basePrincipal={sheet.summary.basePrincipal}
            items={analytics.tierComparisons}
            numberFormat={numberFormat}
          />
        </div>
      )}

      {/* Clean Print-Ready Daily Ledger Table with Inline Sparkbars */}
      <DesktopReportTable
        sheet={sheet}
        analytics={analytics}
        numberFormat={numberFormat}
        tableAlign={tableAlign}
        hideBlankRows={hideBlankRows}
      />

      {/* Institutional Report Footer + Brand Sign-off */}
      <footer className="report-paper-footer">
        <span className="tabular-nums">
          统计周期：{analytics.periodLabel} · 方案：{plan.name} · 档位：{sheet.meta.shortLabel} · 计息口径：
          {workbook.roundingMode === 'trunc' ? '顺序复利（向下截断两位小数）' : '顺序复利（四舍五入）'}
        </span>
        <span>注：以上内容为阶段性历史交易记录汇总，仅供复盘与数据交流参考。</span>
      </footer>

      <div className="report-brand-signoff tabular-nums">
        <span>
          <strong>Allin 贵金属</strong> · 数据截至 {cutoffLabel}
        </span>
        <span>
          {month.monthLabel} · {plan.name} · {sheet.meta.shortLabel}
        </span>
      </div>
    </div>
  );
}
