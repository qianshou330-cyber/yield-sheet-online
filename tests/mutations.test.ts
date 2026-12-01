import { describe, expect, it } from 'vitest';
import { computeReportAnalytics } from '../shared/analytics.ts';
import { computeMonthTierSheet } from '../shared/formula.ts';
import {
  applyAddMonth,
  applyAddRow,
  applyDeleteMonth,
  applyMarketRowPatch,
  applyUpdateMonth,
  inferNextDateLabel,
} from '../shared/mutations.ts';
import {
  buildMonthCalendarRows,
  createSeedWorkbook,
  normalizeWorkbook,
  resolveMonthSheet,
} from '../shared/seedData.ts';
import type { WorkbookState } from '../shared/types.ts';

describe('Multi-month calendar, date progression, and isolation', () => {
  it('fixes inferNextDateLabel so 11月30日 rolls to 12月1日 instead of 11月31日', () => {
    const wb = createSeedWorkbook();
    const nov = resolveMonthSheet(wb, '2026-11');
    expect(nov.marketRows[nov.marketRows.length - 1].dateLabel).toBe('11月30日');
    expect(inferNextDateLabel(nov.marketRows, 2026, 11)).toBe('12月1日');

    // Also test Feb 28 -> Mar 1 and Dec 31 -> Jan 1
    const febRows = buildMonthCalendarRows(2026, 2);
    expect(febRows).toHaveLength(28);
    expect(inferNextDateLabel(febRows, 2026, 2)).toBe('3月1日');

    const decRows = buildMonthCalendarRows(2026, 12);
    expect(decRows).toHaveLength(31);
    expect(inferNextDateLabel(decRows, 2026, 12)).toBe('1月1日');
  });

  it('pre-seeds December 2026 with 31 days and accurate weekend finance rows', () => {
    const wb = createSeedWorkbook();
    expect(wb.months).toHaveLength(2);
    const dec = resolveMonthSheet(wb, '2026-12');
    expect(dec.monthLabel).toBe('12月');
    expect(dec.marketRows).toHaveLength(31);

    const weekendLabels = dec.marketRows
      .filter((r) => r.rowType === 'weekend')
      .map((r) => r.dateLabel);
    expect(weekendLabels).toEqual([
      '12月5日',
      '12月6日',
      '12月12日',
      '12月13日',
      '12月19日',
      '12月20日',
      '12月26日',
      '12月27日',
    ]);
  });

  it('keeps December statistics, charts, and 3-tier comparisons completely isolated from November', () => {
    const wb = createSeedWorkbook();
    const novBefore = computeMonthTierSheet(wb, '2026-11', 'plan-12000', 'regular');

    // Fill Dec 1 trading sessions
    applyMarketRowPatch(wb, '2026-12-01', {
      monthId: '2026-12',
      sessionIndex: 0,
      asset: '黄金现货',
      rate: 0.7,
    });
    applyMarketRowPatch(wb, '2026-12-01', {
      monthId: '2026-12',
      sessionIndex: 1,
      asset: '铂金',
      rate: 0.65,
    });

    const novAfter = computeMonthTierSheet(wb, '2026-11', 'plan-12000', 'regular');
    const decSheet = computeMonthTierSheet(wb, '2026-12', 'plan-12000', 'regular');
    const decAnalytics = computeReportAnalytics(wb, '2026-12', 'regular', decSheet, '2026-12');

    // November must be 100% untouched
    expect(novAfter.summary.totalProfit).toBe(novBefore.summary.totalProfit);
    expect(novAfter.summary.filledDays).toBe(28);

    // December must ONLY count Dec 1 (fresh start from 12,000 + 24,000 leverage = 36,000)
    expect(decSheet.title).toBe(
      'Allin未来贵金属板块12000本金12月收益情况【普通成员】一天2期订单',
    );
    expect(decSheet.rows.every((r) => r.dateLabel.startsWith('12月'))).toBe(true);
    expect(decSheet.summary.filledDays).toBe(1);
    expect(decSheet.rows[0].startPosition).toBe(36000);
    // 36000 * 0.7% = 252, then 36252 * 0.65% = 235.638 -> trunc 235.63 => total 487.63
    expect(decSheet.summary.totalProfit).toBe(487.63);

    // Report analytics for December must ONLY contain Dec 1, and all 3 comparison tiers must be December-only
    expect(decAnalytics.filledRows).toHaveLength(1);
    expect(decAnalytics.periodLabel).toBe('12月1日 — 12月1日');
    expect(decAnalytics.tierComparisons.every((t) => t.totalProfit < 2000)).toBe(true);
  });

  it('supports toggling December to pure-principal mode and adding future months (fresh or carryover)', () => {
    const wb = createSeedWorkbook();

    // Toggle December off leverage template -> pure 12,000 principal start
    applyUpdateMonth(wb, '2026-12', { includeLeverage: false });
    const decPure = computeMonthTierSheet(wb, '2026-12', 'plan-12000', 'regular');
    expect(decPure.rows[0].startPosition).toBe(12000);
    expect(decPure.rows[5].closingAdjustment).toBe(0);

    // Add January 2027 in carryover mode from November 2026
    const added = applyAddMonth(wb, {
      year: 2027,
      month: 1,
      startMode: 'carryover',
      carryoverFromMonthId: '2026-11',
    });
    expect(added.createdMonthId).toBe('2027-01');
    const janSheet = computeMonthTierSheet(wb, '2027-01', 'plan-12000', 'regular');
    const novSheet = computeMonthTierSheet(wb, '2026-11', 'plan-12000', 'regular');
    expect(janSheet.monthLabel).toBe('2027年1月');
    expect(janSheet.rows[0].startPosition).toBe(novSheet.summary.latestPosition);
    expect(janSheet.summary.totalProfit).toBe(0);

    // Adding a row to Jan 2027 uses real calendar progression
    const rowRes = applyAddRow(wb, { monthId: '2027-01', rowType: 'trading' });
    expect(rowRes.createdDate).toBe('2月1日');
  });

  it('migrates legacy single-month snapshots without losing November edits while adding December 2026', () => {
    const seed = createSeedWorkbook();
    const legacy: WorkbookState = {
      brandPrefix: seed.brandPrefix,
      monthLabel: '11月',
      roundingMode: 'trunc',
      marketRows: structuredClone(seed.marketRows),
      plans: structuredClone(seed.plans),
    };
    legacy.marketRows[28].weekendFinanceRate = 0.35;

    const migrated = normalizeWorkbook(legacy);
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.months?.map((m) => m.id)).toEqual(['2026-11', '2026-12']);
    expect(migrated.months?.[0].marketRows[28].weekendFinanceRate).toBe(0.35);
    expect(migrated.months?.[1].marketRows).toHaveLength(31);
  });

  it('clears dangling carryoverFromMonthId when deleting a source month', () => {
    const wb = createSeedWorkbook();
    applyAddMonth(wb, { year: 2027, month: 1, startMode: 'fresh', includeLeverage: false });
    applyAddMonth(wb, {
      year: 2027,
      month: 2,
      startMode: 'carryover',
      carryoverFromMonthId: '2027-01',
    });

    applyDeleteMonth(wb, '2027-01');
    const feb = resolveMonthSheet(wb, '2027-02');
    expect(feb.startMode).toBe('fresh');
    expect(feb.carryoverFromMonthId).toBeUndefined();

    const febSheet = computeMonthTierSheet(wb, '2027-02', 'plan-12000', 'regular');
    expect(febSheet.summary.basePrincipal).toBe(12000);
  });
});
