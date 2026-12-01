import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { computeReportAnalytics } from '../../shared/analytics.ts';
import { computeMonthTierSheet } from '../../shared/formula.ts';
import {
  TIER_METAS,
  TIER_ORDER,
  type MonthSheet,
  type NumberFormatMode,
  type PrincipalPlan,
  type TableAlignMode,
  type TierId,
  type WorkbookState,
} from '../../shared/types.ts';
import { downloadBlob, renderElementToPngBlob } from '../utils/export.ts';
import {
  formatMoney,
  formatPrincipalLabel,
  formatSignedMoney,
  formatSignedRate,
} from '../utils/format.ts';
import {
  buildBatchPngTasks,
  createZipBlob,
  sanitizeFileNamePart,
  type BatchExportTask,
  type ZipEntryInput,
} from '../utils/zip.ts';
import { YieldMindmapCanvas } from './mindmap/YieldMindmapView.tsx';
import {
  ReportDocument,
  resolveDataCutoffLabel,
  type AppTheme,
} from './report/ReportDocument.tsx';
import { YieldTable } from './YieldTable.tsx';

export type BatchExportSource = 'report-desktop' | 'report-mobile' | 'table';

interface BatchPngExportModalProps {
  workbook: WorkbookState;
  months: MonthSheet[];
  activeMonth: MonthSheet;
  activePlan: PrincipalPlan;
  activeTierId: TierId;
  source: BatchExportSource;
  theme: AppTheme;
  numberFormat: NumberFormatMode;
  tableAlign: TableAlignMode;
  compactRows?: boolean;
  showCharts?: boolean;
  showComparison?: boolean;
  hideBlankRows: boolean;
  onExportSingle: () => Promise<void>;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const NOOP = () => {};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}

export function BatchPngExportModal({
  workbook,
  months,
  activeMonth,
  activePlan,
  activeTierId,
  source,
  theme,
  numberFormat,
  tableAlign,
  compactRows = false,
  showCharts = true,
  showComparison = true,
  hideBlankRows,
  onExportSingle,
  onClose,
  onNotify,
}: BatchPngExportModalProps) {
  const [mode, setMode] = useState<'single' | 'batch'>('batch');
  const [selectedPlanIds, setSelectedPlanIds] = useState<string[]>(() =>
    activeMonth.plans.map((p) => p.id),
  );
  const [selectedTierIds, setSelectedTierIds] = useState<TierId[]>(() => [...TIER_ORDER]);
  const [includeMindmap, setIncludeMindmap] = useState(false);

  const [running, setRunning] = useState(false);
  const [activeTaskKey, setActiveTaskKey] = useState<string | null>(null);
  const [doneKeys, setDoneKeys] = useState<string[]>([]);
  const [progressText, setProgressText] = useState('');
  const [currentRenderTask, setCurrentRenderTask] = useState<BatchExportTask | null>(null);
  const [zipBackupReady, setZipBackupReady] = useState(false);

  const offscreenTargetRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(false);
  const completedZipEntriesRef = useRef<ZipEntryInput[]>([]);

  const batchTasks = useMemo(
    () =>
      buildBatchPngTasks({
        month: activeMonth,
        selectedPlanIds,
        selectedTierIds,
        primaryKind: source,
        includeMindmap,
        mindmapFocusTierId: activeTierId,
      }),
    [activeMonth, selectedPlanIds, selectedTierIds, source, includeMindmap, activeTierId],
  );

  const sourceLabel =
    source === 'report-mobile'
      ? '手机竖版战报 (750px)'
      : source === 'report-desktop'
        ? '完整私募月报长图'
        : '在线收益明细表';

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !running) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [running, onClose]);

  const togglePlan = (planId: string) => {
    setSelectedPlanIds((prev) =>
      prev.includes(planId) ? prev.filter((id) => id !== planId) : [...prev, planId],
    );
  };

  const toggleTier = (tierId: TierId) => {
    setSelectedTierIds((prev) =>
      prev.includes(tierId) ? prev.filter((id) => id !== tierId) : [...prev, tierId],
    );
  };

  const handleConfirm = async () => {
    if (running) return;

    if (mode === 'single') {
      setRunning(true);
      setProgressText(`正在生成当前单张 2x 高清图（${activePlan.name} · ${TIER_METAS[activeTierId].shortLabel}）…`);
      try {
        await onExportSingle();
        onClose();
      } finally {
        setRunning(false);
        setProgressText('');
      }
      return;
    }

    if (batchTasks.length === 0) {
      onNotify('请至少勾选 1 个本金方案和 1 个成员档位');
      return;
    }

    cancelRef.current = false;
    completedZipEntriesRef.current = [];
    setZipBackupReady(false);
    setDoneKeys([]);
    setRunning(true);

    let successCount = 0;

    try {
      for (let i = 0; i < batchTasks.length; i += 1) {
        if (cancelRef.current) break;

        const task = batchTasks[i];
        setActiveTaskKey(task.key);
        setCurrentRenderTask(task);
        setProgressText(`正在生成并下载第 ${i + 1} / ${batchTasks.length} 张：${task.displayLabel}…`);

        await nextPaint();
        await sleep(110);

        const el = offscreenTargetRef.current;
        if (!el || cancelRef.current) break;

        const bgColor =
          task.kind === 'mindmap'
            ? theme === 'obsidian'
              ? '#121418'
              : '#efede6'
            : theme === 'obsidian'
              ? '#101113'
              : '#ffffff';

        // Do NOT hardcode 1240 for report-desktop: 3-session (~1600px) and 4-session (~1900px)
        // tables must auto-expand via renderElementToPngBlob so right-hand columns are never clipped.
        const fixedWidth =
          task.kind === 'report-mobile'
            ? 750
            : task.kind === 'mindmap'
              ? 1360
              : undefined;

        const blob = await renderElementToPngBlob(el, {
          fixedWidth,
          hideBlankRows: task.kind === 'table' ? hideBlankRows : false,
          backgroundColor: bgColor,
        });

        const fileName = `${task.fileNameBase}.png`;
        downloadBlob(blob, fileName);

        const bytes = new Uint8Array(await blob.arrayBuffer());
        completedZipEntriesRef.current.push({ name: fileName, data: bytes });
        successCount += 1;
        setDoneKeys((prev) => [...prev, task.key]);

        if (i < batchTasks.length - 1 && !cancelRef.current) {
          await sleep(360);
        }
      }

      if (cancelRef.current) {
        setProgressText(`已停止，已完成下载 ${successCount} 张高清图`);
        onNotify(`已停止批量导出，已下载 ${successCount} 张高清 PNG`);
      } else {
        setProgressText(`全部 ${successCount} 张 2x 超清 PNG 已完成下载！`);
        onNotify(`一键批量导出完成：共 ${successCount} 张高清 PNG 已下载`);
      }
      if (completedZipEntriesRef.current.length > 1) {
        setZipBackupReady(true);
      }
    } catch {
      setProgressText('批量生成过程中遇到异常，可重试或点击下方打包下载已完成图片');
      onNotify('批量导出 PNG 失败，请稍后重试');
      if (completedZipEntriesRef.current.length > 0) {
        setZipBackupReady(true);
      }
    } finally {
      setRunning(false);
      setActiveTaskKey(null);
      setCurrentRenderTask(null);
    }
  };

  const handleDownloadZipFallback = () => {
    const entries = completedZipEntriesRef.current;
    if (entries.length === 0) return;
    const zipBlob = createZipBlob(entries);
    const zipName = sanitizeFileNamePart(
      `${activeMonth.monthLabel}-全套${entries.length}张高清收益图`,
    );
    downloadBlob(zipBlob, `${zipName}.zip`);
    onNotify(`已将 ${entries.length} 张高清 PNG 打包为 1 个 ZIP 下载`);
  };

  // Offscreen rendered sheet & analytics for the active task
  const offscreenData = useMemo(() => {
    if (!currentRenderTask) return null;
    const plan = activeMonth.plans.find((p) => p.id === currentRenderTask.planId);
    if (!plan) return null;
    const sheet = computeMonthTierSheet(
      workbook,
      activeMonth.id,
      plan.id,
      currentRenderTask.tierId,
    );
    const analytics = computeReportAnalytics(
      workbook,
      plan.id,
      currentRenderTask.tierId,
      sheet,
      activeMonth.id,
    );
    return { plan, sheet, analytics };
  }, [currentRenderTask, activeMonth, workbook]);

  const progressPct =
    batchTasks.length > 0 ? Math.round((doneKeys.length / batchTasks.length) * 100) : 0;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-export-modal-title"
      onClick={() => {
        if (!running) onClose();
      }}
    >
      <div
        className="modal-card batch-export-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="batch-export-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Download size={16} />
            <span>导出高清图片（{sourceLabel}）</span>
          </h2>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="关闭导出弹窗"
            disabled={running}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {/* Two Clear Choices: Single Page vs One-Click Full Set */}
          <div className="batch-mode-grid">
            <button
              type="button"
              id="batch-mode-single-btn"
              className={`batch-mode-card ${mode === 'single' ? 'active' : ''}`}
              disabled={running}
              onClick={() => setMode('single')}
            >
              <div className="batch-mode-head">
                <span className="batch-mode-title">
                  <ImageIcon size={15} />
                  <span>仅导出本页面</span>
                </span>
                <span className="batch-count-pill">1 张</span>
              </div>
              <span className="batch-mode-desc">
                {activeMonth.monthLabel} · {activePlan.name} · {TIER_METAS[activeTierId].shortLabel}
              </span>
            </button>

            <button
              type="button"
              id="batch-mode-all-btn"
              className={`batch-mode-card ${mode === 'batch' ? 'active' : ''}`}
              disabled={running}
              onClick={() => setMode('batch')}
            >
              <div className="batch-mode-head">
                <span className="batch-mode-title">
                  <Layers size={15} />
                  <span>一键导出全套方案</span>
                </span>
                <span className="batch-count-pill">
                  {batchTasks.length} 张
                </span>
              </div>
              <span className="batch-mode-desc">
                自动覆盖 {activeMonth.plans.map((p) => formatPrincipalLabel(p.basePrincipal)).join(' / ')} 本金 × 普通2期 · 推广3期 · 合伙人4期
              </span>
            </button>
          </div>

          {/* Batch Selection Panel */}
          {mode === 'batch' && (
            <div className="batch-selector-box">
              <div className="batch-selector-group">
                <div className="batch-selector-label">
                  <span>选择本金方案（当前月共 {activeMonth.plans.length} 个方案）</span>
                  <span>
                    已选 {selectedPlanIds.length}/{activeMonth.plans.length}
                  </span>
                </div>
                <div className="batch-chip-list">
                  {activeMonth.plans.map((p) => {
                    const checked = selectedPlanIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`batch-check-chip ${checked ? 'checked' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={running}
                          onChange={() => togglePlan(p.id)}
                        />
                        <span>{p.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="batch-selector-group">
                <div className="batch-selector-label">
                  <span>选择成员档位</span>
                  <span>已选 {selectedTierIds.length}/3</span>
                </div>
                <div className="batch-chip-list">
                  {TIER_ORDER.map((tid) => {
                    const checked = selectedTierIds.includes(tid);
                    const meta = TIER_METAS[tid];
                    return (
                      <label
                        key={tid}
                        className={`batch-check-chip ${checked ? 'checked' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={running}
                          onChange={() => toggleTier(tid)}
                        />
                        <span>{meta.shortLabel}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <label className="checkbox-row" style={{ marginTop: 2 }}>
                <input
                  type="checkbox"
                  checked={includeMindmap}
                  disabled={running}
                  onChange={(e) => setIncludeMindmap(e.target.checked)}
                />
                <Sparkles size={14} />
                <span>
                  同时附带各本金方案的「✦ 收益全景脑图」（额外 +{selectedPlanIds.length} 张）
                </span>
              </label>

              {/* Live Queue Preview */}
              <div className="batch-preview-list tabular-nums">
                {batchTasks.length === 0 ? (
                  <div className="batch-preview-item">请至少勾选 1 个方案和 1 个档位</div>
                ) : (
                  batchTasks.map((task, idx) => {
                    const isDone = doneKeys.includes(task.key);
                    const isActive = activeTaskKey === task.key;
                    return (
                      <div
                        key={task.key}
                        className={`batch-preview-item ${isDone ? 'done' : isActive ? 'running' : ''}`}
                      >
                        <span>
                          {idx + 1}. {task.displayLabel}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          {isDone ? (
                            <>
                              <CheckCircle2 size={13} />
                              <span>已下载</span>
                            </>
                          ) : isActive ? (
                            <>
                              <Loader2 size={13} className="spin-icon" />
                              <span>生成中…</span>
                            </>
                          ) : (
                            <span>待生成</span>
                          )}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Progress Bar */}
          {(running || progressText) && (
            <div className="batch-progress-wrap">
              <div className="batch-progress-top">
                <span>{progressText}</span>
                {mode === 'batch' && <span className="tabular-nums">{progressPct}%</span>}
              </div>
              {mode === 'batch' && (
                <div className="batch-progress-track">
                  <div className="batch-progress-fill" style={{ width: `${progressPct}%` }} />
                </div>
              )}
            </div>
          )}

          {mode === 'batch' && (
            <p className="batch-hint-note">
              将直接逐张下载全部 {batchTasks.length} 张 2x 超清 PNG 到你的下载文件夹（免解压）。首次批量下载时，如果浏览器上方弹出「允许下载多个文件」，点一次「允许」即可全部收齐。
            </p>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {zipBackupReady && !running && (
              <button
                type="button"
                id="batch-zip-fallback-btn"
                className="btn-outline"
                onClick={handleDownloadZipFallback}
              >
                <Archive size={14} />
                <span>浏览器漏下？打包成 1 个 ZIP</span>
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {running ? (
              <button
                type="button"
                className="btn-outline"
                onClick={() => {
                  cancelRef.current = true;
                }}
              >
                停止剩余导出
              </button>
            ) : (
              <button type="button" className="btn-outline" onClick={onClose}>
                关闭
              </button>
            )}

            <button
              type="button"
              id="batch-export-confirm-btn"
              className="btn-primary"
              disabled={running || (mode === 'batch' && batchTasks.length === 0)}
              onClick={() => void handleConfirm()}
            >
              {running ? (
                <>
                  <Loader2 size={14} className="spin-icon" />
                  <span>正在逐张导出…</span>
                </>
              ) : mode === 'single' ? (
                <>
                  <Check size={14} />
                  <span>导出当前 1 张 PNG</span>
                </>
              ) : (
                <>
                  <Download size={14} />
                  <span>一键逐张导出全部 {batchTasks.length} 张 PNG</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Offscreen Silent Render Stage (Never causes screen flicker!) */}
      {currentRenderTask && offscreenData && (
        <div className="batch-offscreen-host" aria-hidden="true">
          <div
            ref={offscreenTargetRef}
            className={
              currentRenderTask.kind === 'report-desktop'
                ? 'report-paper desktop'
                : currentRenderTask.kind === 'report-mobile'
                  ? 'report-paper mobile'
                  : currentRenderTask.kind === 'table'
                    ? 'sheet-card'
                    : ''
            }
            style={{
              width:
                currentRenderTask.kind === 'report-mobile'
                  ? 750
                  : currentRenderTask.kind === 'mindmap'
                    ? 1360
                    : currentRenderTask.kind === 'report-desktop'
                      ? 'max-content'
                      : undefined,
              minWidth: currentRenderTask.kind === 'report-desktop' ? 1240 : undefined,
            }}
          >
            {(currentRenderTask.kind === 'report-desktop' ||
              currentRenderTask.kind === 'report-mobile') && (
              <ReportDocument
                workbook={workbook}
                month={activeMonth}
                plan={offscreenData.plan}
                sheet={offscreenData.sheet}
                analytics={offscreenData.analytics}
                layoutMode={currentRenderTask.kind === 'report-mobile' ? 'mobile' : 'desktop'}
                theme={theme}
                numberFormat={numberFormat}
                tableAlign={tableAlign}
                showCharts={showCharts}
                showComparison={showComparison}
                hideBlankRows={hideBlankRows}
              />
            )}

            {currentRenderTask.kind === 'mindmap' && (
              <YieldMindmapCanvas
                workbook={workbook}
                months={months}
                activeMonth={activeMonth}
                activePlan={offscreenData.plan}
                activeTierId={currentRenderTask.tierId}
                numberFormat={numberFormat}
                surface={theme === 'obsidian' ? 'dark' : 'light'}
                singleTierOnly={false}
                exportForm="landscape"
                zoom={1}
                staticForExport
              />
            )}

            {currentRenderTask.kind === 'table' && (
              <>
                <header className="top-header">
                  <div className="header-brand">
                    <div className="title-block">
                      <div className="title-row-inline">
                        <h1 style={{ margin: 0, fontSize: 18, color: '#ffffff' }}>
                          {offscreenData.sheet.title}
                        </h1>
                        <span className="title-tier-pill">
                          {offscreenData.sheet.meta.shortLabel}
                        </span>
                      </div>
                      <p className="header-subtitle">
                        <span>
                          {activeMonth.year}年{activeMonth.month}月 · {offscreenData.plan.name} ·
                          累计收益 {formatSignedMoney(offscreenData.sheet.summary.totalProfit, numberFormat)}（
                          {formatSignedRate(offscreenData.sheet.summary.totalReturnRate)}）· 最新仓位{' '}
                          {formatMoney(offscreenData.sheet.summary.latestPosition, numberFormat)}
                        </span>
                      </p>
                    </div>
                  </div>
                </header>

                <YieldTable
                  sheet={offscreenData.sheet}
                  planName={offscreenData.plan.name}
                  numberFormat={numberFormat}
                  tableAlign={tableAlign}
                  compactRows={compactRows}
                  flashRow={null}
                  onPatchMarketRow={NOOP}
                  onSaveRemark={NOOP}
                  onAddRow={NOOP}
                  onDeleteRow={NOOP}
                />

                <div className="sheet-export-brand-footer tabular-nums">
                  <span>
                    <strong>Allin 贵金属</strong> · 数据截至{' '}
                    {resolveDataCutoffLabel(activeMonth, offscreenData.analytics)}
                  </span>
                  <span>
                    {offscreenData.plan.name} · {offscreenData.sheet.meta.shortLabel}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
