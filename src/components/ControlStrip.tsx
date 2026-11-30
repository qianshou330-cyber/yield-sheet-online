import { useEffect, useState } from 'react';
import { CalendarDays, Pencil, Plus, Sparkles, X } from 'lucide-react';
import {
  TIER_METAS,
  TIER_ORDER,
  type ComputedSheetSummary,
  type MonthSheet,
  type NumberFormatMode,
  type PrincipalPlan,
  type TierId,
} from '../../shared/types.ts';
import { formatMoney, formatSignedMoney } from '../utils/format.ts';

interface ControlStripProps {
  months: MonthSheet[];
  activeMonth: MonthSheet;
  monthFilledCounts: Record<string, { filled: number; total: number }>;
  plans: PrincipalPlan[];
  activePlanId: string;
  activeTierId: TierId;
  tierLatestPositions: Record<TierId, number>;
  summary: ComputedSheetSummary;
  numberFormat: NumberFormatMode;
  hasMonthLeverageTemplate: boolean;
  onSelectMonth: (monthId: string) => void;
  onOpenAddMonth: () => void;
  onDeleteMonth: (monthId: string, monthLabel: string) => void;
  onToggleMonthLeverage: (enabled: boolean) => void;
  onSelectPlan: (planId: string) => void;
  onSelectTier: (tierId: TierId) => void;
  onOpenAddPlan: () => void;
  onDeletePlan: (planId: string, planName: string) => void;
  onUpdatePrincipal: (nextPrincipal: number) => void;
}

export function ControlStrip({
  months,
  activeMonth,
  monthFilledCounts,
  plans,
  activePlanId,
  activeTierId,
  tierLatestPositions,
  summary,
  numberFormat,
  hasMonthLeverageTemplate,
  onSelectMonth,
  onOpenAddMonth,
  onDeleteMonth,
  onToggleMonthLeverage,
  onSelectPlan,
  onSelectTier,
  onOpenAddPlan,
  onDeletePlan,
  onUpdatePrincipal,
}: ControlStripProps) {
  const [editingPrincipal, setEditingPrincipal] = useState(false);
  const [draftPrincipal, setDraftPrincipal] = useState(String(summary.basePrincipal));

  useEffect(() => {
    setDraftPrincipal(String(summary.basePrincipal));
  }, [summary.basePrincipal, activePlanId, activeMonth.id]);

  const commitPrincipal = () => {
    setEditingPrincipal(false);
    const cleaned = draftPrincipal.replace(/[,，\s]/g, '').trim();
    const num = Number(cleaned);
    if (Number.isFinite(num) && num >= 0 && num !== summary.basePrincipal) {
      onUpdatePrincipal(Math.round(num * 100) / 100);
    } else {
      setDraftPrincipal(String(summary.basePrincipal));
    }
  };

  const isCarryover = activeMonth.startMode === 'carryover';

  return (
    <section className="control-strip" aria-label="月份切换、方案切换与核心收益指标">
      {/* Row 1: Independent Month Switcher */}
      <div className="month-bar hide-on-export">
        <div className="switcher-group" role="tablist" aria-label="统计月份">
          <span className="switcher-label">
            <CalendarDays size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            统计月份
          </span>
          {months.map((m) => {
            const isActive = m.id === activeMonth.id;
            const counts = monthFilledCounts[m.id] ?? {
              filled: 0,
              total: m.marketRows.length,
            };
            const isBuiltin = m.id === '2026-11' || m.id === '2026-12';
            return (
              <div
                key={m.id}
                role="tab"
                id={`month-tab-${m.id}`}
                aria-selected={isActive}
                tabIndex={0}
                className={`month-pill ${isActive ? 'active' : ''}`}
                onClick={() => onSelectMonth(m.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectMonth(m.id);
                  }
                }}
              >
                <span>{m.monthLabel}</span>
                <span className="month-pill-count tabular-nums">
                  {counts.filled}/{counts.total}天
                </span>
                {!isBuiltin && months.length > 1 && (
                  <button
                    type="button"
                    className="plan-pill-del"
                    aria-label={`删除${m.monthLabel}`}
                    title={`删除 ${m.year}年${m.month}月`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteMonth(m.id, m.monthLabel);
                    }}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            id="add-month-btn"
            className="add-month-btn"
            onClick={onOpenAddMonth}
          >
            <Plus size={13} />
            <span>新增月份</span>
          </button>
        </div>

        <div className="month-mode-actions">
          {isCarryover ? (
            <span
              className="month-mode-tag"
              title="本月首日起投仓位自动衔接上月底最新仓位，收益与截图仍仅统计本月"
            >
              承接上月底仓位滚存
            </span>
          ) : (
            <button
              type="button"
              id="toggle-month-leverage-btn"
              className={`month-leverage-btn ${hasMonthLeverageTemplate ? 'active' : ''}`}
              onClick={() => onToggleMonthLeverage(!hasMonthLeverageTemplate)}
              title={
                hasMonthLeverageTemplate
                  ? '当前本月套用首日2倍增配+第6天收回增配模板，点击可一键切换为纯本金无增配'
                  : '当前本月为纯本金独立起算，点击可一键套用首日2倍增配+第6天收回增配模板'
              }
            >
              <Sparkles size={12} />
              <span>
                {hasMonthLeverageTemplate
                  ? `${activeMonth.monthLabel}：首日2倍增配模板`
                  : `${activeMonth.monthLabel}：纯本金无增配`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Principal Plan & Tier Switcher */}
      <div className="switcher-row hide-on-export">
        <div className="switcher-group" role="tablist" aria-label="本金方案">
          <span className="switcher-label">本金方案</span>
          {plans.map((plan) => {
            const isActive = plan.id === activePlanId;
            const isDefault = plan.id === 'plan-12000' || plan.id === 'plan-16000';
            return (
              <div
                key={plan.id}
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                className={`plan-pill ${isActive ? 'active' : ''}`}
                onClick={() => onSelectPlan(plan.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPlan(plan.id);
                  }
                }}
              >
                <span className="tabular-nums">{plan.name}</span>
                {!isDefault && plans.length > 1 && (
                  <button
                    type="button"
                    className="plan-pill-del"
                    aria-label={`删除${plan.name}`}
                    title="删除自定义方案"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeletePlan(plan.id, plan.name);
                    }}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            id="add-plan-btn"
            className="add-plan-btn"
            onClick={onOpenAddPlan}
          >
            <Plus size={13} />
            <span>新增本金方案</span>
          </button>
        </div>

        <div className="tier-segmented" role="tablist" aria-label="成员档位">
          {TIER_ORDER.map((tierId) => {
            const meta = TIER_METAS[tierId];
            const isActive = tierId === activeTierId;
            return (
              <button
                key={tierId}
                id={`tier-tab-${tierId}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`tier-tab ${isActive ? 'active' : ''}`}
                onClick={() => onSelectTier(tierId)}
              >
                <span>{meta.shortLabel}</span>
                <span className="tier-tab-val tabular-nums">
                  {formatMoney(tierLatestPositions[tierId], numberFormat)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 3: Per-Month KPI Summary Strip */}
      <div className="kpi-strip">
        <div className="kpi-items">
          <div className="kpi-item">
            <span className="kpi-label">
              {isCarryover ? '月初承接仓位' : '初始本金'}
            </span>
            {editingPrincipal && !isCarryover ? (
              <input
                id="principal-inline-input"
                className="kpi-inline-input tabular-nums"
                value={draftPrincipal}
                autoFocus
                aria-label="编辑初始本金"
                onChange={(e) => setDraftPrincipal(e.target.value)}
                onBlur={commitPrincipal}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitPrincipal();
                  if (e.key === 'Escape') {
                    setDraftPrincipal(String(summary.basePrincipal));
                    setEditingPrincipal(false);
                  }
                }}
              />
            ) : isCarryover ? (
              <span className="kpi-value tabular-nums">
                {formatMoney(summary.basePrincipal, numberFormat)}
              </span>
            ) : (
              <button
                type="button"
                id="principal-edit-btn"
                className="kpi-editable-btn tabular-nums"
                title={`点击修改 ${activeMonth.monthLabel} 初始本金，当月收益与仓位自动联动重算`}
                onClick={() => {
                  setDraftPrincipal(String(summary.basePrincipal));
                  setEditingPrincipal(true);
                }}
              >
                <span>{formatMoney(summary.basePrincipal, numberFormat)}</span>
                <Pencil size={12} className="hide-on-export" style={{ color: '#9a6d0e' }} />
              </button>
            )}
          </div>

          <div className="kpi-item">
            <span className="kpi-label">当前最新仓位</span>
            <span className="kpi-value tabular-nums" data-testid="kpi-latest-position">
              {formatMoney(summary.latestPosition, numberFormat)}
            </span>
          </div>

          <div className="kpi-item">
            <span className="kpi-label">{activeMonth.monthLabel}累计收益</span>
            <span className="kpi-value profit tabular-nums" data-testid="kpi-total-profit">
              {formatSignedMoney(summary.totalProfit, numberFormat)}
            </span>
          </div>

          <div className="kpi-item">
            <span className="kpi-label">{activeMonth.monthLabel}收益率</span>
            <span className="kpi-value gold tabular-nums">
              {summary.totalReturnRate >= 0 ? '+' : ''}
              {summary.totalReturnRate.toFixed(2)}%
            </span>
          </div>
        </div>

        <div className="kpi-meta-right tabular-nums">
          <span className="kpi-chip">
            日均收益 {formatSignedMoney(summary.avgDailyProfit, numberFormat)}
          </span>
          <span className="kpi-chip">
            已录入 {summary.filledDays} / {summary.totalDays} 天
          </span>
        </div>
      </div>
    </section>
  );
}
