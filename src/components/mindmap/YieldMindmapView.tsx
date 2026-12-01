import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Download,
  Eye,
  GitBranch,
  Layers,
  Maximize2,
  Monitor,
  Presentation,
  ReceiptText,
  Shield,
  Smartphone,
  Sparkles,
  SunMoon,
  Table2,
  TrendingUp,
} from 'lucide-react';
import { computeReportAnalytics, type ReportAnalytics } from '../../../shared/analytics.ts';
import { computeMonthTierSheet } from '../../../shared/formula.ts';
import {
  TIER_METAS,
  TIER_ORDER,
  type ComputedTierSheet,
  type MonthSheet,
  type NumberFormatMode,
  type PrincipalPlan,
  type TierId,
  type WorkbookState,
} from '../../../shared/types.ts';
import { exportElementToPng } from '../../utils/export.ts';
import {
  formatMoney,
  formatPrincipalLabel,
  formatSignedMoney,
  formatSignedPrincipalLabel,
  formatSignedRate,
} from '../../utils/format.ts';
import { resolveDataCutoffLabel, type AppTheme } from '../report/ReportDocument.tsx';

type MindmapSurface = 'dark' | 'light';
type MindmapExportForm = 'landscape' | 'vertical';

interface TierMindmapData {
  tierId: TierId;
  sheet: ComputedTierSheet;
  analytics: ReportAnalytics;
  weekdayProfit: number;
  weekendProfit: number;
  weekendSharePct: number;
  lossCompDays: number;
  sessionTotals: Array<{ label: string; profit: number }>;
  weekly: Array<{ label: string; profit: number; isPeak: boolean }>;
  peakRowId: string | null;
  peakLabel: string;
  adjustments: Array<{ dateLabel: string; delta: number; remark: string }>;
}

function buildTierMindmapData(
  workbook: WorkbookState,
  month: MonthSheet,
  plan: PrincipalPlan,
  tierId: TierId,
): TierMindmapData {
  const sheet = computeMonthTierSheet(workbook, month.id, plan.id, tierId);
  const analytics = computeReportAnalytics(workbook, plan.id, tierId, sheet, month.id);

  let weekdayProfit = 0;
  let weekendProfit = 0;
  let lossCompDays = 0;
  const adjustments: Array<{ dateLabel: string; delta: number; remark: string }> = [];

  for (const row of sheet.rows) {
    const dayProfit = row.dailyTotalProfit ?? 0;
    if (row.rowType === 'weekend') {
      weekendProfit += dayProfit;
    } else {
      weekdayProfit += dayProfit;
    }
    const hasLossComp =
      row.sessions.some((s) => s.isLossComp) || Boolean(row.weekendBonusLossComp);
    if (hasLossComp) {
      lossCompDays += 1;
    }
    const delta = (row.openingAdjustment || 0) + (row.closingAdjustment || 0);
    if (delta !== 0) {
      adjustments.push({
        dateLabel: row.dateLabel,
        delta,
        remark: row.remark,
      });
    }
  }

  const sessionTotals = Array.from({ length: sheet.meta.sessionCount }, (_, idx) => ({
    label: sheet.meta.sessionShortHeaders[idx] || `第${idx + 1}期`,
    profit:
      Math.round(
        sheet.rows.reduce((sum, r) => sum + (r.sessions[idx]?.profit ?? 0), 0) * 100,
      ) / 100,
  }));

  const weekBuckets = [
    { label: 'W1（1-7日）', slice: sheet.rows.slice(0, 7) },
    { label: 'W2（8-14日）', slice: sheet.rows.slice(7, 14) },
    { label: 'W3（15-21日）', slice: sheet.rows.slice(14, 21) },
    { label: 'W4（22日-月末）', slice: sheet.rows.slice(21) },
  ];
  const weekValues = weekBuckets.map((b) => ({
    label: b.label,
    profit: Math.round(b.slice.reduce((s, r) => s + (r.dailyTotalProfit ?? 0), 0) * 100) / 100,
  }));
  const maxWeekProfit = Math.max(...weekValues.map((w) => w.profit), 0.01);
  const weekly = weekValues.map((w) => ({
    ...w,
    isPeak: w.profit > 0 && w.profit === maxWeekProfit,
  }));

  let peakRowId: string | null = null;
  if (analytics.peakDay) {
    const found = sheet.rows.find((r) => r.dateLabel === analytics.peakDay?.dateLabel);
    peakRowId = found?.id ?? null;
  }

  const totalProfit = sheet.summary.totalProfit;
  const weekendSharePct =
    totalProfit > 0 ? Math.round((weekendProfit / totalProfit) * 1000) / 10 : 0;

  return {
    tierId,
    sheet,
    analytics,
    weekdayProfit: Math.round(weekdayProfit * 100) / 100,
    weekendProfit: Math.round(weekendProfit * 100) / 100,
    weekendSharePct,
    lossCompDays,
    sessionTotals,
    weekly,
    peakRowId,
    peakLabel: analytics.peakDay
      ? `${analytics.peakDay.dateLabel} ${formatSignedMoney(analytics.peakDay.profit, 'standard')}`
      : '暂无录入',
    adjustments,
  };
}

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = (x2 - x1) * 0.52;
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export interface YieldMindmapCanvasProps {
  workbook: WorkbookState;
  months: MonthSheet[];
  activeMonth: MonthSheet;
  activePlan: PrincipalPlan;
  activeTierId: TierId;
  numberFormat: NumberFormatMode;
  surface: MindmapSurface;
  singleTierOnly: boolean;
  exportForm: MindmapExportForm;
  zoom?: number;
  staticForExport?: boolean;
  onSelectTier?: (tierId: TierId) => void;
  onJumpToPeakDay?: (tierId: TierId, rowId: string) => void;
  onJumpToNextMonth?: (nextMonthId: string | null) => void;
}

export function YieldMindmapCanvas({
  workbook,
  months,
  activeMonth,
  activePlan,
  activeTierId,
  numberFormat,
  surface,
  singleTierOnly,
  exportForm,
  zoom = 1,
  staticForExport = false,
  onSelectTier,
  onJumpToPeakDay,
  onJumpToNextMonth,
}: YieldMindmapCanvasProps) {
  const worldRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const tierRefs = useRef<Record<TierId, HTMLElement | null>>({
    regular: null,
    promoter: null,
    partner: null,
  });
  const childRefs = useRef<Array<HTMLElement | null>>([null, null, null, null]);

  const [wires, setWires] = useState<{
    rootLines: Array<{ tierId: TierId; d: string; midX: number; midY: number; active: boolean }>;
    childLines: string[];
  }>({ rootLines: [], childLines: [] });

  const allTierData = useMemo(() => {
    const map = {} as Record<TierId, TierMindmapData>;
    for (const tid of TIER_ORDER) {
      map[tid] = buildTierMindmapData(workbook, activeMonth, activePlan, tid);
    }
    return map;
  }, [workbook, activeMonth, activePlan]);

  const focused = allTierData[activeTierId];
  const visibleTiers = useMemo<TierId[]>(
    () => (singleTierOnly ? [activeTierId] : TIER_ORDER),
    [singleTierOnly, activeTierId],
  );
  const regularProfit = allTierData.regular.sheet.summary.totalProfit;
  const partnerMultiple =
    regularProfit > 0
      ? (allTierData.partner.sheet.summary.totalProfit / regularProfit).toFixed(2)
      : null;

  const activeMonthIdx = months.findIndex((m) => m.id === activeMonth.id);
  const nextMonth = activeMonthIdx >= 0 ? months[activeMonthIdx + 1] ?? null : null;
  const cutoffLabel = resolveDataCutoffLabel(activeMonth, focused.analytics);

  const recalcWires = useCallback(() => {
    if (exportForm === 'vertical') return;
    const rootEl = rootRef.current;
    if (!rootEl) return;

    const getPort = (el: HTMLElement | null, side: 'left' | 'right') => {
      if (!el) return null;
      const shiftX =
        el.classList.contains('active') && el.classList.contains('mm-node-tier') ? 4 : 0;
      return {
        x: (side === 'right' ? el.offsetLeft + el.offsetWidth : el.offsetLeft) + shiftX,
        y: el.offsetTop + el.offsetHeight / 2,
      };
    };

    const rPort = getPort(rootEl, 'right');
    if (!rPort) return;

    const rootLines: Array<{
      tierId: TierId;
      d: string;
      midX: number;
      midY: number;
      active: boolean;
    }> = [];

    for (const tid of visibleTiers) {
      const dst = getPort(tierRefs.current[tid], 'left');
      if (!dst) continue;
      rootLines.push({
        tierId: tid,
        d: bezierPath(rPort.x, rPort.y, dst.x, dst.y),
        midX: (rPort.x + dst.x) / 2,
        midY: (rPort.y + dst.y) / 2,
        active: tid === activeTierId,
      });
    }

    const activeSrc = getPort(tierRefs.current[activeTierId], 'right');
    const childLines: string[] = [];
    if (activeSrc) {
      for (const cel of childRefs.current) {
        const dst = getPort(cel, 'left');
        if (!dst) continue;
        childLines.push(bezierPath(activeSrc.x, activeSrc.y, dst.x, dst.y));
      }
    }

    setWires((prev) => {
      const next = { rootLines, childLines };
      if (JSON.stringify(prev) === JSON.stringify(next)) {
        return prev;
      }
      return next;
    });
  }, [activeTierId, exportForm, visibleTiers]);

  useLayoutEffect(() => {
    recalcWires();
    const raf = window.requestAnimationFrame(recalcWires);
    return () => window.cancelAnimationFrame(raf);
  }, [recalcWires, activeMonth.id, activePlan.id, singleTierOnly, focused.sessionTotals.length]);

  useEffect(() => {
    const el = worldRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => recalcWires());
    ro.observe(el);
    return () => ro.disconnect();
  }, [recalcWires]);

  const maxSessionProfit = Math.max(...focused.sessionTotals.map((s) => Math.abs(s.profit)), 1);
  const firstAdj = focused.adjustments[0];

  const renderTierTopPosition = (tid: TierId): number => {
    if (singleTierOnly) return 248;
    if (tid === 'regular') return 56;
    if (tid === 'promoter') return 246;
    return 436;
  };

  const renderChildCards = (isVertical: boolean) => {
    const cls = isVertical ? 'mm-v-child-card' : 'mm-node mm-node-child';
    return (
      <>
        <section
          ref={(el) => {
            if (!isVertical) childRefs.current[0] = el;
          }}
          className={cls}
          style={isVertical ? undefined : { top: 24 }}
        >
          {!isVertical && <span className="mm-port left active" />}
          <div className="mm-child-head">
            <div className="mm-child-title-wrap">
              <div className="mm-child-icon">
                <BarChart3 size={14} />
              </div>
              <span className="mm-child-title">期次收益拆解</span>
            </div>
            <span className="mm-child-sub tabular-nums">
              工作日累计 {formatSignedMoney(focused.weekdayProfit, numberFormat)}
            </span>
          </div>
          <div className="mm-session-grid tabular-nums">
            {focused.sessionTotals.map((s) => {
              const pct = Math.max(18, Math.round((Math.abs(s.profit) / maxSessionProfit) * 100));
              return (
                <div key={s.label} className="mm-session-item">
                  <div className="mm-session-row">
                    <span className="mm-session-lbl">{s.label}</span>
                    <span className="mm-session-amt">
                      {formatSignedMoney(s.profit, numberFormat)}
                    </span>
                  </div>
                  <div className="mm-bar-track">
                    <div className="mm-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section
          ref={(el) => {
            if (!isVertical) childRefs.current[1] = el;
          }}
          className={cls}
          style={isVertical ? undefined : { top: 206 }}
        >
          {!isVertical && <span className="mm-port left active" />}
          <div className="mm-child-head">
            <div className="mm-child-title-wrap">
              <div className="mm-child-icon">
                <Shield size={14} />
              </div>
              <span className="mm-child-title">周末增值 & 风险保护</span>
            </div>
            <span className="mm-child-sub">
              {focused.sheet.meta.hasWeekendBonus ? '周末增值订单 + 理财双驱动' : '周末统一买入理财收益'}
            </span>
          </div>
          <div className="mm-split-stats tabular-nums">
            <div className="mm-stat-cell">
              <div className="mm-stat-lbl">周末累计收益</div>
              <div className="mm-stat-val pos">
                {formatSignedMoney(focused.weekendProfit, numberFormat)}
              </div>
            </div>
            <div className="mm-stat-cell">
              <div className="mm-stat-lbl">占总收益比例</div>
              <div className="mm-stat-val">{focused.weekendSharePct}%</div>
            </div>
            <div className="mm-stat-cell">
              <div className="mm-stat-lbl">亏损补保护</div>
              <div className="mm-stat-val amber">
                {focused.lossCompDays > 0 ? `${focused.lossCompDays} 天已兜底` : '本月无触发'}
              </div>
            </div>
          </div>
        </section>

        <section
          ref={(el) => {
            if (!isVertical) childRefs.current[2] = el;
          }}
          className={cls}
          style={isVertical ? undefined : { top: 356 }}
        >
          {!isVertical && <span className="mm-port left active" />}
          <div className="mm-child-head">
            <div className="mm-child-title-wrap">
              <div className="mm-child-icon">
                <TrendingUp size={14} />
              </div>
              <span className="mm-child-title">四周复利路线图（Roadmap）</span>
            </div>
            {focused.peakRowId && onJumpToPeakDay && !staticForExport ? (
              <button
                type="button"
                className="mm-child-link-btn tabular-nums"
                title="点击跳回表格并高亮单日峰值这一行"
                onClick={() => onJumpToPeakDay(activeTierId, focused.peakRowId!)}
              >
                <span>峰值：{focused.peakLabel}</span>
                <ArrowRight size={11} />
              </button>
            ) : (
              <span className="mm-child-sub tabular-nums">峰值：{focused.peakLabel}</span>
            )}
          </div>
          <div className="mm-roadmap-steps tabular-nums">
            {focused.weekly.map((w) => (
              <div key={w.label} className={`mm-week-pill ${w.isPeak ? 'peak' : ''}`}>
                <span className="mm-week-lbl">{w.label}</span>
                <span className="mm-week-val">{formatSignedMoney(w.profit, numberFormat)}</span>
              </div>
            ))}
          </div>
        </section>

        <section
          ref={(el) => {
            if (!isVertical) childRefs.current[3] = el;
          }}
          className={cls}
          style={isVertical ? undefined : { top: 506 }}
        >
          {!isVertical && <span className="mm-port left active" />}
          <div className="mm-child-head">
            <div className="mm-child-title-wrap">
              <div className="mm-child-icon">
                <ArrowRight size={14} />
              </div>
              <span className="mm-child-title">资金异动 & 跨月复利结转</span>
            </div>
            <span className="mm-child-sub">自动滚入次月起投仓位</span>
          </div>
          <div className="mm-carry-row tabular-nums">
            <div className="mm-carry-chips">
              {focused.adjustments.length > 0 ? (
                focused.adjustments.slice(0, 3).map((adj, idx) => (
                  <span key={`${adj.dateLabel}-${idx}`} className="mm-carry-chip">
                    {adj.dateLabel} {adj.delta > 0 ? '增配' : '收回'}{' '}
                    {formatSignedPrincipalLabel(adj.delta)}
                  </span>
                ))
              ) : (
                <span className="mm-carry-chip">本月纯本金复利 · 无增配提现</span>
              )}
            </div>
            {onJumpToNextMonth && !staticForExport ? (
              <button
                type="button"
                className="mm-carry-btn"
                title={
                  nextMonth
                    ? `点击直接切换到 ${nextMonth.monthLabel}`
                    : '点击前往创建下个月并沿用结转仓位'
                }
                onClick={() => onJumpToNextMonth(nextMonth?.id ?? null)}
              >
                <span>
                  {nextMonth ? `结转 ${nextMonth.monthLabel}` : '结转次月'} →{' '}
                  {formatMoney(focused.sheet.summary.latestPosition, numberFormat)}
                </span>
              </button>
            ) : (
              <span className="mm-carry-btn">
                {nextMonth ? `结转 ${nextMonth.monthLabel}` : '结转次月'} →{' '}
                {formatMoney(focused.sheet.summary.latestPosition, numberFormat)}
              </span>
            )}
          </div>
        </section>
      </>
    );
  };

  const renderVerticalTree = () => (
    <div
      className={`mm-vertical-poster ${surface === 'light' ? 'mm-surface-light' : ''}`}
      data-export-bg={surface === 'light' ? '#f6f5f1' : '#121418'}
    >
      <div className="mm-v-body">
        <div className="mm-v-header">
          <div>
            <span className="mm-meta-tag">
              <span className="mm-live-dot" />
              <span>
                {activeMonth.year}年{activeMonth.month}月（{focused.sheet.summary.filledDays}/
                {focused.sheet.rows.length}天）
              </span>
            </span>
            <h2 className="mm-v-title">
              {activeMonth.monthLabel} · {activePlan.name} 收益全景脑图
            </h2>
            <p className="mm-v-sub">
              聚焦：{focused.sheet.meta.label}（{focused.sheet.meta.badge}）·{' '}
              {singleTierOnly ? '单档纯净模式' : '三档全景对比'}
            </p>
          </div>
        </div>

        <div className="mm-v-root-card tabular-nums">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="mm-squircle" aria-hidden="true">
              <Layers size={19} />
            </div>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.65 }}>
                ROOT · 初始起投本金
              </div>
              <div className="mm-root-amount">
                {activePlan.basePrincipal.toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 11, opacity: 0.7 }}>聚焦档位收益</div>
            <div style={{ fontSize: 19, fontWeight: 800, color: '#047857' }}>
              {formatSignedMoney(focused.sheet.summary.totalProfit, numberFormat)}
            </div>
            <div style={{ fontSize: 11.5, opacity: 0.78 }}>
              收益率 {formatSignedRate(focused.sheet.summary.totalReturnRate)}
            </div>
          </div>
        </div>

        <div className="mm-v-stem" aria-hidden="true" />

        <div className={`mm-v-tier-grid ${singleTierOnly ? 'single' : ''}`}>
          {visibleTiers.map((tid) => {
            const d = allTierData[tid];
            const isAct = tid === activeTierId;
            return (
              <button
                key={tid}
                type="button"
                className={`mm-v-tier-card tabular-nums ${isAct ? 'active' : ''}`}
                onClick={() => onSelectTier?.(tid)}
              >
                <div className="mm-tier-head" style={{ marginBottom: 6 }}>
                  <span className="mm-tier-name">{TIER_METAS[tid].label}</span>
                  <span className="mm-tier-badge">{TIER_METAS[tid].sessionCount}期</span>
                </div>
                <div className="mm-tier-pos" style={{ fontSize: 18 }}>
                  {formatMoney(d.sheet.summary.latestPosition, numberFormat)}
                </div>
                <div className="mm-tier-profit" style={{ marginTop: 4 }}>
                  {formatSignedMoney(d.sheet.summary.totalProfit, numberFormat)}（
                  {formatSignedRate(d.sheet.summary.totalReturnRate)}）
                </div>
              </button>
            );
          })}
        </div>

        <div className="mm-v-children">{renderChildCards(true)}</div>
      </div>

      <div className="mm-export-footer tabular-nums">
        <span>
          <strong>Allin 贵金属</strong> · 数据截至 {cutoffLabel}
        </span>
        <span>
          {activePlan.name} · {focused.sheet.meta.shortLabel}
        </span>
      </div>
    </div>
  );

  if (exportForm === 'vertical') {
    return renderVerticalTree();
  }

  return (
    <div
      className={`mm-export-stage ${surface === 'light' ? 'mm-surface-light' : ''}`}
      data-export-bg={surface === 'light' ? '#efede6' : '#121418'}
    >
      {/* Stage Top HUD */}
      <div className="mm-stage-hud">
        <div className="mm-meta-pills">
          <div className="mm-meta-tag">
            <span className="mm-live-dot" />
            <span>
              实时同步数据 ·{' '}
              <strong>
                {activeMonth.year}年{activeMonth.month}月（{focused.sheet.summary.filledDays}/
                {focused.sheet.rows.length}天）
              </strong>
            </span>
          </div>
          <div className="mm-meta-tag">
            当前聚焦：
            <strong>
              {focused.sheet.meta.label} · {focused.sheet.meta.badge}
            </strong>
          </div>
        </div>

        <div className="mm-kpi-strip tabular-nums">
          <div className="mm-kpi-cell">
            <span className="mm-kpi-lbl">起投本金</span>
            <span className="mm-kpi-val">{formatMoney(activePlan.basePrincipal, numberFormat)}</span>
          </div>
          <div className="mm-kpi-sep" />
          <div className="mm-kpi-cell">
            <span className="mm-kpi-lbl">选中档位总收益</span>
            <span className="mm-kpi-val pos">
              {formatSignedMoney(focused.sheet.summary.totalProfit, numberFormat)}
            </span>
          </div>
          <div className="mm-kpi-sep" />
          <div className="mm-kpi-cell">
            <span className="mm-kpi-lbl">本金收益率</span>
            <span className="mm-kpi-val pos">
              {formatSignedRate(focused.sheet.summary.totalReturnRate)}
            </span>
          </div>
        </div>
      </div>

      {/* Desktop 3-Level Horizontal Mindmap */}
      <div className={`mm-viewport ${staticForExport ? '' : 'mm-page-desktop-canvas'}`}>
        <div
          ref={worldRef}
          className="mm-world"
          style={{ transform: `scale(${zoom})` }}
        >
          <svg className="mm-wire-svg" viewBox="0 0 1320 650" aria-hidden="true">
            {wires.rootLines.map((line) =>
              line.active ? (
                <g key={line.tierId}>
                  <path className="mm-wire-glow" d={line.d} />
                  <path className="mm-wire-active" d={line.d} />
                  <path className="mm-wire-pulse" d={line.d} />
                </g>
              ) : (
                <path key={line.tierId} className="mm-wire-passive" d={line.d} />
              ),
            )}
            {wires.childLines.map((d, idx) => (
              <g key={`child-${idx}`}>
                <path className="mm-wire-child" d={d} />
                <path className="mm-wire-pulse" d={d} />
              </g>
            ))}
          </svg>

          {/* Mid-Curve ROI Pill Badges */}
          {wires.rootLines.map((line) => {
            const d = allTierData[line.tierId];
            return (
              <div
                key={`badge-${line.tierId}`}
                className={`mm-edge-badge tabular-nums ${line.active ? 'active' : ''}`}
                style={{ left: line.midX, top: line.midY }}
              >
                {TIER_METAS[line.tierId].sessionCount}期 ·{' '}
                {formatSignedRate(d.sheet.summary.totalReturnRate)}
              </div>
            );
          })}

          {/* LEVEL 0: Root Principal Node */}
          <section ref={rootRef} className="mm-node mm-node-root" aria-label="起投本金根节点">
            <div className="mm-eyebrow">
              <span>ROOT · 起投本金</span>
              <span>{activeMonth.id}</span>
            </div>
            <div className="mm-root-row">
              <div className="mm-squircle" aria-hidden="true">
                <Layers size={19} />
              </div>
              <div>
                <div className="mm-root-amount tabular-nums">
                  {activePlan.basePrincipal.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                </div>
                <div className="mm-root-sub">{activePlan.name}</div>
              </div>
            </div>
            <div className="mm-root-tags">
              <span className="mm-mini-tag">
                {focused.sheet.summary.filledDays}/{focused.sheet.rows.length}天已填
              </span>
              <span className="mm-mini-tag">
                {singleTierOnly ? '单档纯净' : '3档同步推演'}
              </span>
              {firstAdj && (
                <span className="mm-mini-tag">
                  {firstAdj.dateLabel} 增配
                  {formatPrincipalLabel(Math.abs(firstAdj.delta))}
                </span>
              )}
            </div>
            <span className="mm-port right active" />
          </section>

          {/* LEVEL 1: Tier Branch Nodes */}
          {visibleTiers.map((tid) => {
            const d = allTierData[tid];
            const isAct = tid === activeTierId;
            const meta = TIER_METAS[tid];
            const desc =
              tid === 'regular'
                ? '2期基础单 + 周末理财'
                : tid === 'promoter'
                  ? '含 8 点增值单 + 周末增值'
                  : partnerMultiple && !singleTierOnly
                    ? `全 4 期复利叠加 · 较普通高 ${partnerMultiple}×`
                    : '全 4 期复利 + 周末增值双驱动';

            return (
              <button
                key={tid}
                type="button"
                ref={(el) => {
                  tierRefs.current[tid] = el;
                }}
                id={`mm-tier-node-${tid}`}
                className={`mm-node mm-node-tier ${isAct ? 'active' : ''}`}
                style={{ top: renderTierTopPosition(tid) }}
                onClick={() => onSelectTier?.(tid)}
              >
                <span className={`mm-port left ${isAct ? 'active' : ''}`} />
                <div className="mm-tier-head">
                  <div className="mm-tier-name-wrap">
                    <span className="mm-tier-dot" />
                    <span className="mm-tier-name">{meta.label}</span>
                  </div>
                  <span className="mm-tier-badge">
                    一天 {meta.sessionCount} 期{tid === 'partner' ? ' · 满配' : ''}
                  </span>
                </div>
                <div className="mm-tier-metrics tabular-nums">
                  <div>
                    <div className="mm-tier-lbl">月末最新仓位</div>
                    <div className="mm-tier-pos">
                      {formatMoney(d.sheet.summary.latestPosition, numberFormat)}
                    </div>
                  </div>
                  <div className="mm-tier-profit-box">
                    <div className="mm-tier-profit">
                      {formatSignedMoney(d.sheet.summary.totalProfit, numberFormat)}
                    </div>
                    <div className="mm-tier-roi">
                      收益率 {formatSignedRate(d.sheet.summary.totalReturnRate)}
                    </div>
                  </div>
                </div>
                <div className="mm-tier-foot">
                  <span>{desc}</span>
                  <span>{isAct ? '● 已展开' : '点击展开 →'}</span>
                </div>
                <span className={`mm-port right ${isAct ? 'active' : ''}`} />
              </button>
            );
          })}

          {/* LEVEL 2: Four Dynamic Child Breakdown Nodes */}
          {renderChildCards(false)}
        </div>
      </div>

      {/* Automatic Mobile Vertical Tree on Narrow Viewports (<960px) */}
      {!staticForExport && (
        <div className="mm-mobile-auto-tree" style={{ padding: '0 12px 14px' }}>
          {renderVerticalTree()}
        </div>
      )}

      {/* Institutional Brand Sign-off Footer (Always visible in exported PNG) */}
      <div className="mm-export-footer tabular-nums">
        <span>
          <strong>Allin 贵金属</strong> · 数据截至 {cutoffLabel} · {activeMonth.monthLabel}收益全景脑图
        </span>
        <span>
          {activePlan.name} · 当前聚焦：{focused.sheet.meta.shortLabel} · 顺序复利实时计算
        </span>
      </div>
    </div>
  );
}

interface YieldMindmapViewProps {
  workbook: WorkbookState;
  months: MonthSheet[];
  activeMonth: MonthSheet;
  activePlan: PrincipalPlan;
  activeTierId: TierId;
  numberFormat: NumberFormatMode;
  theme: AppTheme;
  onToggleTheme: () => void;
  onSelectMonth: (monthId: string) => void;
  onSelectPlan: (planId: string) => void;
  onSelectTier: (tierId: TierId) => void;
  onSwitchView: (mode: 'edit' | 'mindmap' | 'report' | 'reimbursement') => void;
  onJumpToPeakDay: (tierId: TierId, rowId: string) => void;
  onJumpToNextMonth: (nextMonthId: string | null) => void;
  onNotify: (msg: string) => void;
}

export function YieldMindmapView({
  workbook,
  months,
  activeMonth,
  activePlan,
  activeTierId,
  numberFormat,
  theme,
  onToggleTheme,
  onSelectMonth,
  onSelectPlan,
  onSelectTier,
  onSwitchView,
  onJumpToPeakDay,
  onJumpToNextMonth,
  onNotify,
}: YieldMindmapViewProps) {
  const surface: MindmapSurface = theme === 'obsidian' ? 'dark' : 'light';

  const [singleTierOnly, setSingleTierOnly] = useState(false);
  const [exportForm, setExportForm] = useState<MindmapExportForm>('landscape');
  const [zoom, setZoom] = useState(1);
  const [exporting, setExporting] = useState(false);

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const exportCanvasRef = useRef<HTMLDivElement>(null);

  const fitCanvas = useCallback(() => {
    const wrap = stageWrapRef.current;
    if (!wrap) return;
    const availW = Math.max(320, wrap.clientWidth - 40);
    const availH = Math.max(400, window.innerHeight - 230);
    const next = Math.min(1, Math.min(availW / 1320, availH / 650));
    setZoom(Math.max(0.58, Math.round(next * 100) / 100));
  }, []);

  useEffect(() => {
    fitCanvas();
    window.addEventListener('resize', fitCanvas);
    return () => window.removeEventListener('resize', fitCanvas);
  }, [fitCanvas]);

  const handleExportPng = async () => {
    const el = exportCanvasRef.current;
    if (!el) return;
    setExporting(true);
    try {
      const formSuffix = exportForm === 'vertical' ? '手机竖版脑图海报' : '收益全景脑图';
      const scopeSuffix = singleTierOnly ? `-${TIER_METAS[activeTierId].shortLabel}` : '-三档全景';
      const fileBase = `${activeMonth.monthLabel}-${activePlan.name}${scopeSuffix}-${formSuffix}`;
      await exportElementToPng(el, fileBase, {
        fixedWidth: exportForm === 'vertical' ? 750 : 1360,
        backgroundColor: surface === 'light' ? '#efede6' : '#121418',
      });
      onNotify(
        exportForm === 'vertical'
          ? '2x 超清 750px 手机竖版收益脑图海报已生成下载'
          : '2x 超清横版收益全景脑图 (PNG) 已生成下载',
      );
    } catch {
      onNotify('生成脑图图片失败，请稍后重试');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className={`mindmap-page ${surface === 'light' ? 'mm-surface-light' : ''}`}>
      {/* Top Floating Navigation Bar */}
      <header className="mm-topbar">
        <div className="mm-topbar-left">
          <div className="mm-brand-tile" aria-hidden="true">
            <GitBranch size={17} />
          </div>
          <div className="mm-brand-meta">
            <div className="mm-brand-title">
              <span>{activeMonth.monthLabel}收益全景脑图</span>
            </div>
            <div className="mm-brand-sub">
              点中间档位看流光拆解 · 点「峰值/结转」直达表格或下月
            </div>
          </div>

          <div className="view-seg-nav" role="tablist" aria-label="系统主视图切换">
            <button
              type="button"
              id="mm-nav-edit"
              className="view-seg-btn"
              onClick={() => onSwitchView('edit')}
            >
              <Table2 size={13} />
              <span>在线填表</span>
            </button>
            <button
              type="button"
              id="mm-nav-mindmap"
              className="view-seg-btn active"
              aria-selected="true"
            >
              <Sparkles size={13} />
              <span>收益脑图</span>
            </button>
            <button
              type="button"
              id="mm-nav-report"
              className="view-seg-btn"
              onClick={() => onSwitchView('report')}
            >
              <Presentation size={13} />
              <span>客户汇报</span>
            </button>
            <button
              type="button"
              id="mm-nav-reimbursement"
              className="view-seg-btn"
              onClick={() => onSwitchView('reimbursement')}
            >
              <ReceiptText size={13} />
              <span>报销统计</span>
            </button>
          </div>
        </div>

        <div className="mm-topbar-right">
          <select
            aria-label="切换统计月份"
            className="mm-select"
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
            className="mm-select"
            value={activePlan.id}
            onChange={(e) => onSelectPlan(e.target.value)}
          >
            {activeMonth.plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            id="mm-single-tier-toggle"
            className={`mm-chip-btn ${singleTierOnly ? 'active' : ''}`}
            onClick={() => setSingleTierOnly((v) => !v)}
            title="切换「三档全景对比」或「仅看当前档」纯净模式"
          >
            <Eye size={13} />
            <span>{singleTierOnly ? '已开启：仅看当前档' : '仅看当前档'}</span>
          </button>

          <button
            type="button"
            id="mm-export-form-toggle"
            className="mm-chip-btn"
            onClick={() =>
              setExportForm((f) => (f === 'landscape' ? 'vertical' : 'landscape'))
            }
            title="切换横版演示图或 750px 手机竖版微信海报"
          >
            {exportForm === 'landscape' ? <Smartphone size={13} /> : <Monitor size={13} />}
            <span>{exportForm === 'landscape' ? '切竖版微信海报' : '切横版全景脑图'}</span>
          </button>

          <button
            type="button"
            id="mm-surface-toggle"
            className="mm-chip-btn"
            onClick={onToggleTheme}
          >
            <SunMoon size={13} />
            <span>{surface === 'dark' ? '暖白画布' : '黑曜石画布'}</span>
          </button>

          <button
            type="button"
            id="mm-export-png-btn"
            className="mm-chip-btn primary"
            disabled={exporting}
            onClick={() => void handleExportPng()}
          >
            <Download size={13} />
            <span>
              {exporting
                ? '高清生成中…'
                : exportForm === 'vertical'
                  ? '导出竖版脑图海报'
                  : '导出高清脑图 PNG'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Stage */}
      <div
        ref={stageWrapRef}
        className={`mm-stage-shell ${exportForm === 'vertical' ? 'poster-mode' : ''}`}
      >
        <div
          ref={exportCanvasRef}
          style={{
            width: exportForm === 'vertical' ? '750px' : '100%',
            maxWidth: '100%',
            display: 'flex',
            flexDirection: 'column',
            flex: exportForm === 'vertical' ? '0 0 auto' : 1,
          }}
        >
          <YieldMindmapCanvas
            workbook={workbook}
            months={months}
            activeMonth={activeMonth}
            activePlan={activePlan}
            activeTierId={activeTierId}
            numberFormat={numberFormat}
            surface={surface}
            singleTierOnly={singleTierOnly}
            exportForm={exportForm}
            zoom={zoom}
            onSelectTier={onSelectTier}
            onJumpToPeakDay={onJumpToPeakDay}
            onJumpToNextMonth={onJumpToNextMonth}
          />
        </div>

        {/* Bottom Floating Control Dock (Desktop Landscape Only, Excluded from PNG) */}
        {exportForm === 'landscape' && (
          <>
            <div className="mm-floating-dock mm-page-desktop-canvas" role="toolbar" aria-label="脑图缩放与档位控制">
              <button
                type="button"
                className="mm-dock-btn"
                aria-label="缩小画布"
                onClick={() => setZoom((z) => Math.max(0.58, Math.round((z - 0.1) * 100) / 100))}
              >
                −
              </button>
              <span className="mm-zoom-readout tabular-nums">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                className="mm-dock-btn"
                aria-label="放大画布"
                onClick={() => setZoom((z) => Math.min(1.25, Math.round((z + 0.1) * 100) / 100))}
              >
                +
              </button>
              <button type="button" className="mm-dock-btn" onClick={fitCanvas}>
                <Maximize2 size={12} />
                <span>适配画布</span>
              </button>
              <div className="mm-dock-div" />
              {TIER_ORDER.map((tid) => (
                <button
                  key={tid}
                  type="button"
                  className={`mm-dock-btn ${activeTierId === tid ? 'active' : ''}`}
                  onClick={() => onSelectTier(tid)}
                >
                  {TIER_METAS[tid].label} {TIER_METAS[tid].sessionCount}期
                </button>
              ))}
            </div>

            <div className="mm-minimap mm-page-desktop-canvas" aria-hidden="true">
              <div className="mm-minimap-title">
                <span>MINIMAP</span>
                <span>{singleTierOnly ? 'SINGLE' : '3 LEVELS'}</span>
              </div>
              <svg width="118" height="42" viewBox="0 0 118 42">
                <rect x="2" y="14" width="22" height="14" rx="3" style={{ fill: 'var(--mm-radar-root)' }} />
                {TIER_ORDER.map((tid, idx) => (
                  <rect
                    key={tid}
                    x="38"
                    y={2 + idx * 14}
                    width="24"
                    height="10"
                    rx="2.5"
                    style={{
                      fill:
                        tid === activeTierId
                          ? 'var(--mm-emerald-bright)'
                          : singleTierOnly
                            ? 'transparent'
                            : 'var(--mm-radar-node)',
                    }}
                  />
                ))}
                <rect x="76" y="2" width="38" height="7" rx="2" style={{ fill: 'var(--mm-radar-child)' }} />
                <rect x="76" y="12" width="38" height="7" rx="2" style={{ fill: 'var(--mm-radar-child)' }} />
                <rect x="76" y="22" width="38" height="7" rx="2" style={{ fill: 'var(--mm-radar-child)' }} />
                <rect x="76" y="32" width="38" height="7" rx="2" style={{ fill: 'var(--mm-radar-child)' }} />
              </svg>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
