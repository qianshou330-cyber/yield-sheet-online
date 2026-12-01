import { getWorkbookMonths, resolveMonthSheet } from './seedData.ts';
import {
  TIER_METAS,
  type ComputedRowResult,
  type ComputedSessionResult,
  type ComputedTierSheet,
  type PrincipalPlan,
  type RoundingMode,
  type TierId,
  type WorkbookState,
} from './types.ts';

/**
 * Apply 2-decimal precision rounding.
 * - 'trunc': matches Excel ROUNDDOWN(x, 2) used in the original sheets (with tiny epsilon to avoid IEEE-754 floor drift like 274.41999999999996).
 * - 'round': standard half-away-from-zero rounding to 2 decimal places.
 */
export function roundMoney(value: number, mode: RoundingMode = 'trunc'): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  if (mode === 'round') {
    return (sign * Math.round((abs + 1e-10) * 100)) / 100;
  }
  return (sign * Math.floor(abs * 100 + 1e-7)) / 100;
}

/** Exact cent-level addition/subtraction cleanup without changing truncation behavior. */
export function exactCent(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildDefaultSheetTitle(
  workbook: Pick<WorkbookState, 'brandPrefix' | 'monthLabel'>,
  plan: Pick<PrincipalPlan, 'basePrincipal'>,
  tierId: TierId,
): string {
  const meta = TIER_METAS[tierId];
  return `${workbook.brandPrefix}${plan.basePrincipal}本金${workbook.monthLabel}收益情况【${meta.label}】${meta.badge}`;
}

function computeTierSheetInternal(
  workbook: WorkbookState,
  planId: string,
  tierId: TierId,
  monthId: string | undefined,
  visitedMonths: Set<string>,
): ComputedTierSheet {
  const month = resolveMonthSheet(workbook, monthId);
  const plan = month.plans.find((p) => p.id === planId) ?? month.plans[0];
  const meta = TIER_METAS[tierId];
  const tierConfig = plan.tiers[tierId] ?? { rowNotes: {} };
  const roundingMode = workbook.roundingMode;

  let openingPrincipal = exactCent(plan.basePrincipal);
  const hasCarryoverSource =
    month.startMode === 'carryover' &&
    Boolean(month.carryoverFromMonthId) &&
    !visitedMonths.has(month.carryoverFromMonthId!) &&
    getWorkbookMonths(workbook).some((m) => m.id === month.carryoverFromMonthId);
  if (hasCarryoverSource && month.carryoverFromMonthId) {
    visitedMonths.add(month.id);
    const prevSheet = computeTierSheetInternal(
      workbook,
      plan.id,
      tierId,
      month.carryoverFromMonthId,
      visitedMonths,
    );
    openingPrincipal = exactCent(prevSheet.summary.latestPosition);
  }

  const title =
    tierConfig.titleOverride && tierConfig.titleOverride.trim().length > 0
      ? tierConfig.titleOverride
      : buildDefaultSheetTitle(
          { brandPrefix: workbook.brandPrefix, monthLabel: month.monthLabel },
          plan,
          tierId,
        );

  const rows: ComputedRowResult[] = [];
  let prevEndPosition = openingPrincipal;
  let totalProfit = 0;
  let filledDays = 0;
  let netCapitalAdjusted = 0;
  let latestFilledPosition = openingPrincipal;
  let initialStartPosition = openingPrincipal;

  for (let i = 0; i < month.marketRows.length; i += 1) {
    const market = month.marketRows[i];
    const note = tierConfig.rowNotes[market.id] ?? {};
    const openingAdjustment = exactCent(note.openingAdjustment ?? 0);
    const closingAdjustment = exactCent(note.closingAdjustment ?? 0);
    const remark = note.remark ?? '';

    const startPosition = exactCent(prevEndPosition + openingAdjustment);
    if (i === 0) {
      initialStartPosition = startPosition;
      latestFilledPosition = startPosition;
    }

    netCapitalAdjusted = exactCent(netCapitalAdjusted + openingAdjustment + closingAdjustment);

    const sessions: ComputedSessionResult[] = [];
    let weekendBonusProfit: number | null = null;
    let weekendFinanceProfit: number | null = null;
    let dailyTotalProfit: number | null = null;
    let runningPosition = startPosition;
    let hasAnyData = false;

    if (market.rowType === 'weekend') {
      // Populate empty session placeholders to keep array shape predictable
      for (let s = 0; s < meta.sessionCount; s += 1) {
        sessions.push({
          asset: market.sessions[s]?.asset ?? '',
          rate: market.sessions[s]?.rate ?? null,
          isLossComp: Boolean(market.sessions[s]?.isLossComp),
          profit: null,
          positionAfter: null,
        });
      }

      if (meta.hasWeekendBonus) {
        const bonusRate = market.weekendBonusRate;
        const finRate = market.weekendFinanceRate;
        let sum = 0;
        if (bonusRate !== null && Number.isFinite(bonusRate)) {
          hasAnyData = true;
          weekendBonusProfit = roundMoney(runningPosition * (bonusRate / 100), roundingMode);
          runningPosition = exactCent(runningPosition + weekendBonusProfit);
          sum = exactCent(sum + weekendBonusProfit);
        }
        if (finRate !== null && Number.isFinite(finRate)) {
          hasAnyData = true;
          weekendFinanceProfit = roundMoney(runningPosition * (finRate / 100), roundingMode);
          runningPosition = exactCent(runningPosition + weekendFinanceProfit);
          sum = exactCent(sum + weekendFinanceProfit);
        }
        if (hasAnyData) {
          dailyTotalProfit = sum;
        }
      } else {
        const finRate = market.weekendFinanceRate;
        if (finRate !== null && Number.isFinite(finRate)) {
          hasAnyData = true;
          weekendFinanceProfit = roundMoney(runningPosition * (finRate / 100), roundingMode);
          runningPosition = exactCent(runningPosition + weekendFinanceProfit);
          dailyTotalProfit = weekendFinanceProfit;
        }
      }
    } else {
      let sum = 0;
      for (let s = 0; s < meta.sessionCount; s += 1) {
        const input = market.sessions[s] ?? { asset: '', rate: null, isLossComp: false };
        if (input.rate !== null && Number.isFinite(input.rate)) {
          hasAnyData = true;
          const profit = roundMoney(runningPosition * (input.rate / 100), roundingMode);
          runningPosition = exactCent(runningPosition + profit);
          sum = exactCent(sum + profit);
          sessions.push({
            asset: input.asset,
            rate: input.rate,
            isLossComp: Boolean(input.isLossComp),
            profit,
            positionAfter: runningPosition,
          });
        } else {
          sessions.push({
            asset: input.asset,
            rate: null,
            isLossComp: Boolean(input.isLossComp),
            profit: null,
            positionAfter: null,
          });
        }
      }
      if (hasAnyData) {
        dailyTotalProfit = sum;
      }
    }

    const endPosition = exactCent(runningPosition + closingAdjustment);

    if (hasAnyData && dailyTotalProfit !== null) {
      totalProfit = exactCent(totalProfit + dailyTotalProfit);
      filledDays += 1;
      latestFilledPosition = endPosition;
    } else if (openingAdjustment !== 0 || closingAdjustment !== 0) {
      latestFilledPosition = endPosition;
    }

    rows.push({
      id: market.id,
      dateLabel: market.dateLabel,
      rowType: market.rowType,
      startPosition,
      openingAdjustment,
      closingAdjustment,
      remark,
      sessions,
      weekendBonusRate: market.weekendBonusRate,
      weekendBonusLossComp: Boolean(market.weekendBonusLossComp),
      weekendFinanceRate: market.weekendFinanceRate,
      weekendBonusProfit,
      weekendFinanceProfit,
      dailyTotalProfit,
      endPosition,
      hasAnyData,
    });

    prevEndPosition = endPosition;
  }

  const basePrincipal = openingPrincipal;
  const totalReturnRate =
    basePrincipal > 0 ? Math.round((totalProfit / basePrincipal) * 10000) / 100 : 0;
  const avgDailyProfit = filledDays > 0 ? exactCent(totalProfit / filledDays) : 0;

  return {
    monthId: month.id,
    monthLabel: month.monthLabel,
    planId: plan.id,
    tierId,
    meta,
    title,
    rows,
    summary: {
      basePrincipal,
      initialStartPosition,
      latestPosition: latestFilledPosition,
      totalProfit,
      netCapitalAdjusted,
      totalReturnRate,
      filledDays,
      totalDays: rows.length,
      avgDailyProfit,
    },
  };
}

export function computeTierSheet(
  workbook: WorkbookState,
  planId: string,
  tierId: TierId,
  monthId?: string,
): ComputedTierSheet {
  return computeTierSheetInternal(workbook, planId, tierId, monthId, new Set());
}

export function computeMonthTierSheet(
  workbook: WorkbookState,
  monthId: string,
  planId: string,
  tierId: TierId,
): ComputedTierSheet {
  return computeTierSheetInternal(workbook, planId, tierId, monthId, new Set());
}
