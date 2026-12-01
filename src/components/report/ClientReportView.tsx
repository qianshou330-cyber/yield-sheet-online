import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  ArrowLeft,
  BarChart3,
  ChevronDown,
  Download,
  EyeOff,
  FileSpreadsheet,
  GitBranch,
  Layers,
  Monitor,
  ReceiptText,
  SlidersHorizontal,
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
import { BatchPngExportModal } from '../BatchPngExportModal.tsx';
import { ReportDocument, type AppTheme, type ReportLayoutMode } from './ReportDocument.tsx';

interface ClientReportViewProps {
  workbook: WorkbookState;
  months: MonthSheet[];
  activeMonth: MonthSheet;
  activePlan: PrincipalPlan;
  activeTierId: TierId;
  activeSheet: ComputedTierSheet;
  theme: AppTheme;
  onToggleTheme: () => void;
  numberFormat: NumberFormatMode;
  tableAlign: TableAlignMode;
  onToggleTableAlign: () => void;
  onSelectMonth: (monthId: string) => void;
  onSelectPlan: (planId: string) => void;
  onSelectTier: (tierId: TierId) => void;
  onBackToEdit: () => void;
  onOpenMindmapView: () => void;
  onOpenReimbursementView: () => void;
  onNotify: (msg: string) => void;
}

export function ClientReportView({
  workbook,
  months,
  activeMonth,
  activePlan,
  activeTierId,
  activeSheet,
  theme,
  onToggleTheme,
  numberFormat,
  tableAlign,
  onToggleTableAlign,
  onSelectMonth,
  onSelectPlan,
  onSelectTier,
  onBackToEdit,
  onOpenMindmapView,
  onOpenReimbursementView,
  onNotify,
}: ClientReportViewProps) {
  const [layoutMode, setLayoutMode] = useState<ReportLayoutMode>('desktop');
  const [showCharts, setShowCharts] = useState(true);
  const [showComparison, setShowComparison] = useState(true);
  const [hideBlankRows, setHideBlankRows] = useState(true);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);

  const reportCanvasRef = useRef<HTMLDivElement>(null);
  const displayMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!displayMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (displayMenuRef.current && !displayMenuRef.current.contains(e.target as Node)) {
        setDisplayMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDisplayMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [displayMenuOpen]);

  const activeDisplayCount =
    (showCharts ? 1 : 0) +
    (showComparison ? 1 : 0) +
    (hideBlankRows ? 1 : 0) +
    (layoutMode === 'desktop' && tableAlign === 'center' ? 1 : 0);
  const totalDisplayCount = layoutMode === 'desktop' ? 4 : 3;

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

  const handleExportSinglePng = async () => {
    if (!reportCanvasRef.current) return;
    try {
      const modeSuffix = layoutMode === 'mobile' ? '手机竖版战报' : '完整私募月报';
      const fileBase = `${activeMonth.monthLabel}-${activePlan.name}-${activeSheet.meta.label}${activeSheet.meta.sessionCount}期-${modeSuffix}`;
      await exportElementToPng(reportCanvasRef.current, fileBase, {
        fixedWidth: layoutMode === 'mobile' ? 750 : undefined,
        backgroundColor: theme === 'obsidian' ? '#101113' : '#ffffff',
      });
      onNotify(
        layoutMode === 'mobile'
          ? `${activeMonth.monthLabel} 2x 超清手机竖版战绩海报已生成下载`
          : `${activeMonth.monthLabel} 2x 超清完整客户月报长图已生成下载`,
      );
    } catch {
      onNotify('生成高清图片失败，请稍后重试');
    }
  };

  const handleExportExcel = async () => {
    const fileBase = `${activeMonth.monthLabel}-${activePlan.name}-${activeSheet.meta.label}-${activeSheet.meta.sessionCount}期`;
    await exportSheetToExcel(activeSheet, fileBase);
    onNotify(`${activeMonth.monthLabel} Excel (.xlsx) 报表已导出`);
  };

  return (
    <div className="report-page-shell">
      {/* Compact Single-Row Floating Preview & Export Control Bar */}
      <div className="report-toolbar">
        <div className="report-toolbar-left">
          <button
            type="button"
            id="back-to-edit-btn"
            className="btn-outline"
            onClick={onBackToEdit}
          >
            <ArrowLeft size={14} />
            <span>表格</span>
          </button>

          <button
            type="button"
            id="report-open-mindmap-btn"
            className="btn-outline"
            onClick={onOpenMindmapView}
            title="切换至全新「✦ 收益脑图」全景交互视图"
          >
            <GitBranch size={14} />
            <span>脑图</span>
          </button>

          <button
            type="button"
            id="report-open-reimbursement-btn"
            className="btn-outline"
            onClick={onOpenReimbursementView}
            title="切换至「报销统计」，自动统计上下级关系与团队报销金额"
          >
            <ReceiptText size={14} />
            <span>报销</span>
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
              <span>完整长图</span>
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
              <span>手机战报</span>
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
                {m.monthLabel}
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

          <div className="report-display-wrap" ref={displayMenuRef}>
            <button
              type="button"
              id="report-display-options-btn"
              className="btn-outline"
              aria-expanded={displayMenuOpen}
              onClick={() => setDisplayMenuOpen((v) => !v)}
            >
              <SlidersHorizontal size={13} />
              <span>显示项</span>
              <span className="report-display-badge tabular-nums">
                {activeDisplayCount}/{totalDisplayCount}
              </span>
              <ChevronDown size={13} />
            </button>

            {displayMenuOpen && (
              <div className="report-display-popover" role="menu">
                <label className="report-display-option">
                  <span className="report-display-option-left">
                    <BarChart3 size={13} />
                    <span>收益走势图</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={showCharts}
                    onChange={(e) => setShowCharts(e.target.checked)}
                  />
                </label>

                <label className="report-display-option">
                  <span className="report-display-option-left">
                    <Layers size={13} />
                    <span>三档复利对比</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={showComparison}
                    onChange={(e) => setShowComparison(e.target.checked)}
                  />
                </label>

                <label className="report-display-option">
                  <span className="report-display-option-left">
                    <EyeOff size={13} />
                    <span>隐藏未录入空行</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={hideBlankRows}
                    onChange={(e) => setHideBlankRows(e.target.checked)}
                  />
                </label>

                {layoutMode === 'desktop' && (
                  <label className="report-display-option">
                    <span className="report-display-option-left">
                      <AlignCenter size={13} />
                      <span>明细表居中对齐</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={tableAlign === 'center'}
                      onChange={onToggleTableAlign}
                    />
                  </label>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="report-toolbar-right">
          <button
            type="button"
            id="report-theme-toggle-btn"
            className="theme-toggle-btn"
            onClick={onToggleTheme}
          >
            <span className="theme-toggle-dot" aria-hidden="true" />
            <span>{theme === 'classic' ? '黑曜石高定' : '经典蓝白'}</span>
          </button>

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
            style={{ padding: '6px 11px', fontSize: 12 }}
            onClick={() => setBatchModalOpen(true)}
          >
            <Download size={13} />
            <span>
              {layoutMode === 'mobile' ? '导出手机竖版战报 (PNG)' : '导出完整高清长图 (PNG)'}
            </span>
          </button>
        </div>
      </div>

      {/* Report Canvas (Exported 1:1 at 2x Retina) */}
      <div className={`report-stage ${layoutMode}`}>
        <div
          ref={reportCanvasRef}
          className={`report-paper ${layoutMode}`}
          data-export-bg={theme === 'obsidian' ? '#101113' : '#ffffff'}
        >
          <ReportDocument
            workbook={workbook}
            month={activeMonth}
            plan={activePlan}
            sheet={activeSheet}
            analytics={analytics}
            layoutMode={layoutMode}
            theme={theme}
            numberFormat={numberFormat}
            tableAlign={tableAlign}
            showCharts={showCharts}
            showComparison={showComparison}
            hideBlankRows={hideBlankRows}
          />
        </div>
      </div>

      {batchModalOpen && (
        <BatchPngExportModal
          workbook={workbook}
          months={months}
          activeMonth={activeMonth}
          activePlan={activePlan}
          activeTierId={activeTierId}
          source={layoutMode === 'mobile' ? 'report-mobile' : 'report-desktop'}
          theme={theme}
          numberFormat={numberFormat}
          tableAlign={tableAlign}
          showCharts={showCharts}
          showComparison={showComparison}
          hideBlankRows={hideBlankRows}
          onExportSingle={handleExportSinglePng}
          onClose={() => setBatchModalOpen(false)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
