import { computeTierSheet, exactCent } from './formula.ts';
import {
  TIER_METAS,
  TIER_ORDER,
  type ComputedRowResult,
  type ComputedTierSheet,
  type RowType,
  type TierId,
  type WorkbookState,
} from './types.ts';

export interface DailyChartPoint {
  id: string;
  dateLabel: string;
  shortDate: string;
  rowType: RowType;
  dailyProfit: number;
  cumulativeProfit: number;
  endPosition: number;
  orderCount: number;
}

export interface AssetStat {
  asset: string;
  count: number;
  avgRate: number;
  sharePercent: number;
}

export interface TierComparisonItem {
  tierId: TierId;
  label: string;
  shortLabel: string;
  badge: string;
  sessionCount: 2 | 3 | 4;
  initialStartPosition: number;
  latestPosition: number;
  totalProfit: number;
  totalReturnRate: number;
  avgDailyProfit: number;
  barPercent: number;
  isCurrent: boolean;
}

export interface ReportAnalytics {
  filledRows: ComputedRowResult[];
  points: DailyChartPoint[];
  maxDailyProfit: number;
  minDailyProfit: number;
  peakDay: { dateLabel: string; profit: number } | null;
  positiveDays: number;
  positiveDayRatio: number;
  totalOrders: number;
  tradingDays: number;
  weekendDays: number;
  assetStats: AssetStat[];
  tierComparisons: TierComparisonItem[];
  periodLabel: string;
}

function toShortDate(dateLabel: string): string {
  const m = dateLabel.match(/^(\d+)月(\d+)日$/);
  if (m) return `${m[1]}/${m[2]}`;
  return dateLabel;
}

export function computeReportAnalytics(
  workbook: WorkbookState,
  planId: string,
  tierId: TierId,
  precomputedSheet?: ComputedTierSheet,
  monthId?: string,
): ReportAnalytics {
  const sheet = precomputedSheet ?? computeTierSheet(workbook, planId, tierId, monthId);
  const resolvedMonthId = monthId ?? sheet.monthId;
  const filledRows = sheet.rows.filter((r) => r.hasAnyData && r.dailyTotalProfit !== null);

  const points: DailyChartPoint[] = [];
  let cumulativeProfit = 0;
  let maxDailyProfit = Number.NEGATIVE_INFINITY;
  let minDailyProfit = Number.POSITIVE_INFINITY;
  let peakDay: { dateLabel: string; profit: number } | null = null;
  let positiveDays = 0;
  let totalOrders = 0;
  let tradingDays = 0;
  let weekendDays = 0;

  const assetMap = new Map<string, { count: number; rateSum: number }>();

  for (const row of filledRows) {
    const dailyProfit = row.dailyTotalProfit ?? 0;
    cumulativeProfit = exactCent(cumulativeProfit + dailyProfit);

    if (dailyProfit > maxDailyProfit) {
      maxDailyProfit = dailyProfit;
      peakDay = { dateLabel: row.dateLabel, profit: dailyProfit };
    }
    if (dailyProfit < minDailyProfit) {
      minDailyProfit = dailyProfit;
    }
    if (dailyProfit > 0) {
      positiveDays += 1;
    }

    let dayOrders = 0;
    if (row.rowType === 'weekend') {
      weekendDays += 1;
      if (row.weekendBonusProfit !== null) dayOrders += 1;
      if (row.weekendFinanceProfit !== null) dayOrders += 1;
    } else {
      tradingDays += 1;
      for (const s of row.sessions) {
        if (s.rate !== null) {
          dayOrders += 1;
          const cleanAsset = s.asset.trim() || '未标注品种';
          const prev = assetMap.get(cleanAsset) ?? { count: 0, rateSum: 0 };
          prev.count += 1;
          prev.rateSum += s.rate;
          assetMap.set(cleanAsset, prev);
        }
      }
    }

    totalOrders += dayOrders;

    points.push({
      id: row.id,
      dateLabel: row.dateLabel,
      shortDate: toShortDate(row.dateLabel),
      rowType: row.rowType,
      dailyProfit,
      cumulativeProfit,
      endPosition: row.endPosition,
      orderCount: dayOrders,
    });
  }

  if (!Number.isFinite(maxDailyProfit)) {
    maxDailyProfit = 0;
  }
  if (!Number.isFinite(minDailyProfit)) {
    minDailyProfit = 0;
  }

  const totalTradingOrders = Array.from(assetMap.values()).reduce((acc, v) => acc + v.count, 0);
  const assetStats: AssetStat[] = Array.from(assetMap.entries())
    .map(([asset, stats]) => ({
      asset,
      count: stats.count,
      avgRate: Math.round((stats.rateSum / stats.count) * 100) / 100,
      sharePercent:
        totalTradingOrders > 0
          ? Math.round((stats.count / totalTradingOrders) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.count - a.count || b.avgRate - a.avgRate);

  const rawTierData = TIER_ORDER.map((tId) => {
    const tSheet =
      tId === tierId ? sheet : computeTierSheet(workbook, planId, tId, resolvedMonthId);
    const meta = TIER_METAS[tId];
    return {
      tierId: tId,
      label: meta.label,
      shortLabel: meta.shortLabel,
      badge: meta.badge,
      sessionCount: meta.sessionCount,
      initialStartPosition: tSheet.summary.initialStartPosition,
      latestPosition: tSheet.summary.latestPosition,
      totalProfit: tSheet.summary.totalProfit,
      totalReturnRate: tSheet.summary.totalReturnRate,
      avgDailyProfit: tSheet.summary.avgDailyProfit,
      isCurrent: tId === tierId,
    };
  });

  const maxTierProfit = Math.max(...rawTierData.map((t) => Math.max(0, t.totalProfit)), 1);
  const tierComparisons: TierComparisonItem[] = rawTierData.map((item) => ({
    ...item,
    barPercent: Math.max(
      8,
      Math.min(100, Math.round((Math.max(0, item.totalProfit) / maxTierProfit) * 1000) / 10),
    ),
  }));

  const periodLabel =
    filledRows.length > 0
      ? `${filledRows[0].dateLabel} — ${filledRows[filledRows.length - 1].dateLabel}`
      : '暂无已录入周期';

  const positiveDayRatio =
    filledRows.length > 0
      ? Math.round((positiveDays / filledRows.length) * 1000) / 10
      : 0;

  return {
    filledRows,
    points,
    maxDailyProfit,
    minDailyProfit,
    peakDay,
    positiveDays,
    positiveDayRatio,
    totalOrders,
    tradingDays,
    weekendDays,
    assetStats,
    tierComparisons,
    periodLabel,
  };
}
