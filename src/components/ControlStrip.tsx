import { useEffect, useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import {
  TIER_METAS,
  TIER_ORDER,
  type ComputedSheetSummary,
  type NumberFormatMode,
  type PrincipalPlan,
  type TierId,
} from '../../shared/types.ts';
import { formatMoney, formatSignedMoney } from '../utils/format.ts';

interface ControlStripProps {
  plans: PrincipalPlan[];
  activePlanId: string;
  activeTierId: TierId;
  tierLatestPositions: Record<TierId, number>;
  summary: ComputedSheetSummary;
  numberFormat: NumberFormatMode;
  onSelectPlan: (planId: string) => void;
  onSelectTier: (tierId: TierId) => void;
  onOpenAddPlan: () => void;
  onDeletePlan: (planId: string, planName: string) => void;
  onUpdatePrincipal: (nextPrincipal: number) => void;
}

export function ControlStrip({
  plans,
  activePlanId,
  activeTierId,
  tierLatestPositions,
  summary,
  numberFormat,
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
  }, [summary.basePrincipal, activePlanId]);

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

  return (
    <section className="control-strip" aria-label="方案切换与核心收益指标">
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

      <div className="kpi-strip">
        <div className="kpi-items">
          <div className="kpi-item">
            <span className="kpi-label">初始本金</span>
            {editingPrincipal ? (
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
            ) : (
              <button
                type="button"
                id="principal-edit-btn"
                className="kpi-editable-btn tabular-nums"
                title="点击修改本金，全表 30 天收益与仓位自动联动重算"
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
            <span className="kpi-label">累计总收益</span>
            <span className="kpi-value profit tabular-nums" data-testid="kpi-total-profit">
              {formatSignedMoney(summary.totalProfit, numberFormat)}
            </span>
          </div>

          <div className="kpi-item">
            <span className="kpi-label">累计本金收益率</span>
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
