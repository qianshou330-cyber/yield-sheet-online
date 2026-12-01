import { useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  ArrowLeft,
  BarChart3,
  Download,
  FileSpreadsheet,
  Layers,
  Monitor,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { computeReportAnalytics } from '../../../shared/analytics.ts';
import {
  TIER_METAS,
  TIER_ORDER,
  type ComputedTierSheet,
  type MonthSheet,
  type NumberFormatMode,
  type PrincipalPlan,
  type TableAlignMode,
  type TierId,
  type WorkbookState,
} from '../../../shared/types.ts';
import { exportElementToPng, exportSheetToExcel } from '../../utils/export.ts';
import { formatMoney, formatSignedMoney, formatSignedRate } from '../../utils/format.ts';
import { DesktopReportTable } from './DesktopReportTable.tsx';
import { MobilePosterView } from './MobilePosterView.tsx';
import { CumulativeProfitChart, DailyCadenceChart } from './PerformanceCharts.tsx';
import { TierComparisonStrip } from './TierComparisonStrip.tsx';

type ReportLayoutMode = 'desktop' | 'mobile';

interface ClientReportViewProps {
  workbook: WorkbookState;
  months: MonthSheet[];
  activeMonth: MonthSheet;
  activePlan: PrincipalPlan;
  activeTierId: TierId;
  activeSheet: ComputedTierSheet;
  numberFormat: NumberFormatMode;
  tableAlign: TableAlignMode;
  onToggleTableAlign: () => void;
  onSelectMonth: (monthId: string) => void;
  onSelectPlan: (planId: string) => void;
  onSelectTier: (tierId: TierId) => void;
  onBackToEdit: () => void;
  onNotify: (msg: string) => void;
}

export function ClientReportView({
  workbook,
  months,
  activeMonth,
  activePlan,
  activeTierId,
  activeSheet,
  numberFormat,
  tableAlign,
  onToggleTableAlign,
  onSelectMonth,
  onSelectPlan,
  onSelectTier,
  onBackToEdit,
  onNotify,
}: ClientReportViewProps) {
  const [layoutMode, setLayoutMode] = useState<ReportLayoutMode>('desktop');
  const [showCharts, setShowCharts] = useState(true);
  const [showComparison, setShowComparison] = useState(true);
  const [hideBlankRows, setHideBlankRows] = useState(true);
  const [exporting, setExporting] = useState(false);

  const reportCanvasRef = useRef<HTMLDivElement>(null);

  const analytics = useMemo(
    () =>
      computeReportAnalytics(
        workbook,
        activePlan.id,
        activeTierId,
        activeSheet,
        activeMonth.id,
      ),
    [workbook, activePlan.id, activeTierId, activeSheet, activeMonth.id],
  );

  const handleExportPng = async () => {
    if (!reportCanvasRef.current) return;
    setExporting(true);
    try {
      const modeSuffix = layoutMode === 'mobile' ? '手机竖版战报' : '完整私募月报';
      const fileBase = `${activeMonth.monthLabel}-${activePlan.name}-${activeSheet.meta.label}-${modeSuffix}`;
      await exportElementToPng(
        reportCanvasRef.current,
        fileBase,
        layoutMode === 'mobile' ? 750 : undefined,
      );
      onNotify(
        layoutMode === 'mobile'
          ? `${activeMonth.monthLabel} 2x 超清手机竖版战绩海报已生成下载`
          : `${activeMonth.monthLabel} 2x 超清完整客户月报长图已生成下载`,
      );
    } catch {
      onNotify('生成高清图片失败，请稍后重试');
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = async () => {
    const fileBase = `${activeMonth.monthLabel}-${activePlan.name}-${activeSheet.meta.label}-${activeSheet.meta.sessionCount}期`;
    await exportSheetToExcel(activeSheet, fileBase);
    onNotify(`${activeMonth.monthLabel} Excel (.xlsx) 报表已导出`);
  };

  return (
    <div className="report-page-shell">
      {/* Floating Preview & Export Control Bar (Excluded from Exported PNG) */}
      <div className="report-toolbar">
        <div className="report-toolbar-left">
          <button
            type="button"
            id="back-to-edit-btn"
            className="btn-outline"
            onClick={onBackToEdit}
          >
            <ArrowLeft size={14} />
            <span>返回编辑表格</span>
          </button>

          <div className="report-layout-switch" role="tablist" aria-label="报告导出形态">
            <button
              type="button"
              id="report-mode-desktop"
              role="tab"
              aria-selected={layoutMode === 'desktop'}
              className={`layout-switch-btn ${layoutMode === 'desktop' ? 'active' : ''}`}
              onClick={() => setLayoutMode('desktop')}
            >
              <Monitor size={14} />
              <span>完整报告长图</span>
            </button>
            <button
              type="button"
              id="report-mode-mobile"
              role="tab"
              aria-selected={layoutMode === 'mobile'}
              className={`layout-switch-btn ${layoutMode === 'mobile' ? 'active' : ''}`}
              onClick={() => setLayoutMode('mobile')}
            >
              <Smartphone size={14} />
              <span>手机竖版战报 (750px)</span>
            </button>
          </div>
        </div>

        <div className="report-toolbar-mid">
          <select
            aria-label="切换统计月份"
            id="report-month-select"
            className="report-select"
            value={activeMonth.id}
            onChange={(e) => onSelectMonth(e.target.value)}
          >
            {months.map((m) => (
              <option key={m.id} value={m.id}>
                {m.monthLabel}（独立统计）
              </option>
            ))}
          </select>

          <select
            aria-label="切换本金方案"
            className="report-select"
            value={activePlan.id}
            onChange={(e) => onSelectPlan(e.target.value)}
          >
            {activeMonth.plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="切换成员档位"
            className="report-select"
            value={activeTierId}
            onChange={(e) => onSelectTier(e.target.value as TierId)}
          >
            {TIER_ORDER.map((t) => (
              <option key={t} value={t}>
                {TIER_METAS[t].shortLabel}
              </option>
            ))}
          </select>

          <label className="report-toggle-chip">
            <input
              type="checkbox"
              checked={showCharts}
              onChange={(e) => setShowCharts(e.target.checked)}
            />
            <BarChart3 size={13} />
            <span>收益走势图</span>
          </label>

          <label className="report-toggle-chip">
            <input
              type="checkbox"
              checked={showComparison}
              onChange={(e) => setShowComparison(e.target.checked)}
            />
            <Layers size={13} />
            <span>三档对比</span>
          </label>

          <label className="report-toggle-chip">
            <input
              type="checkbox"
              checked={hideBlankRows}
              onChange={(e) => setHideBlankRows(e.target.checked)}
            />
            <span>隐藏空白日</span>
          </label>

          {layoutMode === 'desktop' && (
            <label className="report-toggle-chip">
              <input
                type="checkbox"
                checked={tableAlign === 'center'}
                onChange={onToggleTableAlign}
              />
              <AlignCenter size={13} />
              <span>文字居中</span>
            </label>
          )}
        </div>

        <div className="report-toolbar-right">
          <button
            type="button"
            className="btn-outline"
            onClick={() => void handleExportExcel()}
          >
            <FileSpreadsheet size={14} />
            <span>Excel</span>
          </button>
          <button
            type="button"
            id="export-report-png-btn"
            className="header-btn header-btn-gold"
            style={{ padding: '7px 14px', fontSize: 13 }}
            disabled={exporting}
            onClick={() => void handleExportPng()}
          >
            <Download size={14} />
            <span>
              {exporting
                ? '高清生成中…'
                : layoutMode === 'mobile'
                  ? '导出手机竖版战报 (PNG)'
                  : '导出完整高清长图 (PNG)'}
            </span>
          </button>
        </div>
      </div>

      {/* Pure Platinum Private Wealth Report Canvas (Exported 1:1 at 2x Retina) */}
      <div className={`report-stage ${layoutMode}`}>
        <div
          ref={reportCanvasRef}
          className={`report-paper ${layoutMode}`}
        >
          {layoutMode === 'mobile' ? (
            <MobilePosterView
              sheet={activeSheet}
              analytics={analytics}
              numberFormat={numberFormat}
              showCharts={showCharts}
              showComparison={showComparison}
              hideBlankRows={hideBlankRows}
            />
          ) : (
            <div className="desktop-report-canvas">
              {/* Platinum Private Wealth Masthead */}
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
                  <h2 className="masthead-title">{activeSheet.title}</h2>
                </div>

                <div className="masthead-highlight tabular-nums">
                  <div className="masthead-stat">
                    <span className="masthead-stat-label">累计总收益</span>
                    <strong className="masthead-stat-profit">
                      {formatSignedMoney(activeSheet.summary.totalProfit, numberFormat)}
                    </strong>
                  </div>
                  <div className="masthead-stat-divider" />
                  <div className="masthead-stat">
                    <span className="masthead-stat-label">累计本金收益率</span>
                    <strong className="masthead-stat-gold">
                      {formatSignedRate(activeSheet.summary.totalReturnRate)}
                    </strong>
                  </div>
                </div>
              </header>

              {/* 4-Card Executive Platinum KPI Bar */}
              <section className="report-kpi-grid tabular-nums" aria-label="核心业绩概览">
                <div className="report-kpi-card">
                  <span className="rk-label">初始本金 → 最新仓位</span>
                  <div className="rk-value">
                    <span className="rk-sub-num">
                      {formatMoney(activeSheet.summary.basePrincipal, 'compact')}
                    </span>
                    <span className="rk-arrow">→</span>
                    <strong>{formatMoney(activeSheet.summary.latestPosition, numberFormat)}</strong>
                  </div>
                  <span className="rk-desc">
                    期初起投仓位 {formatMoney(activeSheet.summary.initialStartPosition, numberFormat)}
                  </span>
                </div>

                <div className="report-kpi-card">
                  <span className="rk-label">累计净收益 / 日均收益</span>
                  <div className="rk-value profit">
                    <strong>
                      {formatSignedMoney(activeSheet.summary.totalProfit, numberFormat)}
                    </strong>
                  </div>
                  <span className="rk-desc">
                    日均收益 {formatSignedMoney(activeSheet.summary.avgDailyProfit, numberFormat)} / 天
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
                    <span className="rk-pill gold">{activeSheet.meta.badge}</span>
                  </div>
                  <span className="rk-desc">
                    交易日 {analytics.tradingDays} 天 · 周末理财 {analytics.weekendDays} 天
                  </span>
                </div>
              </section>

              {/* Dual Custom SVG Performance Charts */}
              {showCharts && (
                <section className="report-charts-grid">
                  <CumulativeProfitChart
                    analytics={analytics}
                    numberFormat={numberFormat}
                  />
                  <DailyCadenceChart
                    analytics={analytics}
                    numberFormat={numberFormat}
                  />
                </section>
              )}

              {/* Same-Principal 3-Tier Benchmark */}
              {showComparison && (
                <div className="report-section-pad">
                  <TierComparisonStrip
                    basePrincipal={activeSheet.summary.basePrincipal}
                    items={analytics.tierComparisons}
                    numberFormat={numberFormat}
                  />
                </div>
              )}

              {/* Clean Print-Ready Daily Ledger Table with Inline Sparkbars */}
              <DesktopReportTable
                sheet={activeSheet}
                analytics={analytics}
                numberFormat={numberFormat}
                tableAlign={tableAlign}
                hideBlankRows={hideBlankRows}
              />

              {/* Institutional Report Footer */}
              <footer className="report-paper-footer">
                <span className="tabular-nums">
                  统计周期：{analytics.periodLabel} · 方案：{activePlan.name} · 档位：{activeSheet.meta.shortLabel} · 计息口径：{workbook.roundingMode === 'trunc' ? '顺序复利（向下截断两位小数）' : '顺序复利（四舍五入）'}
                </span>
                <span>注：以上内容为阶段性历史交易记录汇总，仅供复盘与数据交流参考。</span>
              </footer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
