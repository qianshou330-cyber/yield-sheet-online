import { describe, expect, it } from 'vitest';
import { computeReportAnalytics } from '../shared/analytics.ts';
import { computeTierSheet } from '../shared/formula.ts';
import { createSeedWorkbook } from '../shared/seedData.ts';

describe('computeReportAnalytics', () => {
  it('filters blank upcoming rows and computes monotonic cumulative net profit excluding capital withdrawals', () => {
    const wb = createSeedWorkbook();
    const sheet = computeTierSheet(wb, 'plan-12000', 'regular');
    const analytics = computeReportAnalytics(wb, 'plan-12000', 'regular', sheet);

    expect(analytics.filledRows).toHaveLength(28);
    expect(analytics.periodLabel).toBe('11月1日 — 11月28日');
    expect(analytics.positiveDays).toBe(28);
    expect(analytics.positiveDayRatio).toBe(100);

    // Cumulative net profit must keep increasing smoothly across Nov 6 withdrawal (-24,000)
    const nov5 = analytics.points.find((p) => p.dateLabel === '11月5日')!;
    const nov6 = analytics.points.find((p) => p.dateLabel === '11月6日')!;
    const nov7 = analytics.points.find((p) => p.dateLabel === '11月7日')!;
    expect(nov6.cumulativeProfit).toBeGreaterThan(nov5.cumulativeProfit);
    expect(nov7.cumulativeProfit).toBeGreaterThan(nov6.cumulativeProfit);

    const lastPoint = analytics.points[analytics.points.length - 1];
    expect(lastPoint.cumulativeProfit).toBe(sheet.summary.totalProfit);
    expect(analytics.peakDay?.dateLabel).toBe('11月5日');
    expect(analytics.peakDay?.profit).toBe(576.52);
  });

  it('ranks traded assets by frequency and builds 3-tier same-principal comparison bars', () => {
    const wb = createSeedWorkbook();
    const analytics = computeReportAnalytics(wb, 'plan-16000', 'partner');

    expect(analytics.tradingDays).toBe(20);
    expect(analytics.weekendDays).toBe(8);
    // 20 trading days * 4 sessions + 8 weekend days * 2 legs = 96 total orders
    expect(analytics.totalOrders).toBe(96);
    expect(analytics.assetStats[0].asset).toBe('铂金');
    expect(analytics.assetStats[0].count).toBe(14);

    expect(analytics.tierComparisons).toHaveLength(3);
    const [reg, pro, part] = analytics.tierComparisons;
    expect(reg.isCurrent).toBe(false);
    expect(part.isCurrent).toBe(true);
    expect(part.totalProfit).toBeGreaterThan(pro.totalProfit);
    expect(pro.totalProfit).toBeGreaterThan(reg.totalProfit);
    expect(part.barPercent).toBe(100);
  });
});
