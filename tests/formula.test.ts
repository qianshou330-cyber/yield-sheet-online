import { describe, expect, it } from 'vitest';
import { computeTierSheet, roundMoney } from '../shared/formula.ts';
import { createSeedWorkbook } from '../shared/seedData.ts';

describe('roundMoney', () => {
  it('truncates toward zero like Excel ROUNDDOWN(x, 2)', () => {
    expect(roundMoney(281.28615, 'trunc')).toBe(281.28);
    expect(roundMoney(55.44732, 'trunc')).toBe(55.44);
    expect(roundMoney(113.748264, 'trunc')).toBe(113.74);
    expect(roundMoney(274.4208, 'trunc')).toBe(274.42);
  });

  it('supports standard rounding when requested', () => {
    expect(roundMoney(281.28615, 'round')).toBe(281.29);
    expect(roundMoney(55.44732, 'round')).toBe(55.45);
  });
});

describe('computeTierSheet against all 6 high-resolution reference tables', () => {
  it('matches 12,000 Regular (2-session) exact daily values through Nov 28', () => {
    const wb = createSeedWorkbook();
    const sheet = computeTierSheet(wb, 'plan-12000', 'regular');

    expect(sheet.title).toBe(
      'Allin未来贵金属板块12000本金11月收益情况【普通成员】一天2期订单',
    );

    const byDate = Object.fromEntries(sheet.rows.map((r) => [r.dateLabel, r]));

    expect(byDate['11月1日'].startPosition).toBe(36000);
    expect(byDate['11月1日'].dailyTotalProfit).toBe(108);
    expect(byDate['11月1日'].endPosition).toBe(36108);

    expect(byDate['11月2日'].sessions[0].profit).toBe(274.42);
    expect(byDate['11月2日'].sessions[0].positionAfter).toBe(36382.42);
    expect(byDate['11月2日'].sessions[1].profit).toBe(280.14);
    expect(byDate['11月2日'].dailyTotalProfit).toBe(554.56);
    expect(byDate['11月2日'].endPosition).toBe(36662.56);

    expect(byDate['11月4日'].sessions[1].profit).toBe(281.28);
    expect(byDate['11月6日'].dailyTotalProfit).toBe(573.72);
    expect(byDate['11月6日'].endPosition).toBe(14936.34);

    expect(byDate['11月7日'].dailyTotalProfit).toBe(44.8);
    expect(byDate['11月7日'].endPosition).toBe(14981.14);

    expect(byDate['11月20日'].sessions[0].isLossComp).toBe(true);
    expect(byDate['11月20日'].sessions[0].profit).toBe(85.3);
    // Consistent ROUNDDOWN yields 17262.35 (original sheet used ROUND on Nov 10 only -> +0.02)
    expect(byDate['11月20日'].endPosition).toBe(17262.35);

    expect(byDate['11月28日'].dailyTotalProfit).toBe(55.44);
    expect(byDate['11月28日'].endPosition).toBe(18537.86);

    // Blank Nov 29 & 30 rows carry forward startPosition smoothly
    expect(byDate['11月29日'].dailyTotalProfit).toBeNull();
    expect(byDate['11月29日'].startPosition).toBe(18537.86);
    expect(byDate['11月30日'].dailyTotalProfit).toBeNull();
    expect(byDate['11月30日'].startPosition).toBe(18537.86);

    expect(sheet.summary.filledDays).toBe(28);
    expect(sheet.summary.latestPosition).toBe(18537.86);
  });

  it('matches 16,000 Regular (2-session) exact daily values through Nov 28', () => {
    const wb = createSeedWorkbook();
    const sheet = computeTierSheet(wb, 'plan-16000', 'regular');

    expect(sheet.title).toBe(
      'Allin未来贵金属板块16000本金11月收益情况【普通成员】一天2期订单',
    );
    const byDate = Object.fromEntries(sheet.rows.map((r) => [r.dateLabel, r]));

    expect(byDate['11月1日'].startPosition).toBe(48000);
    expect(byDate['11月1日'].dailyTotalProfit).toBe(144);
    expect(byDate['11月1日'].endPosition).toBe(48144);

    expect(byDate['11月2日'].sessions[0].profit).toBe(365.89);
    expect(byDate['11月2日'].sessions[1].profit).toBe(373.52);
    expect(byDate['11月2日'].endPosition).toBe(48883.41);

    expect(byDate['11月6日'].dailyTotalProfit).toBe(764.96);
    expect(byDate['11月6日'].endPosition).toBe(19915.13);

    expect(byDate['11月20日'].sessions[0].profit).toBe(113.73);
    // Consistent ROUNDDOWN yields 23016.50 (original sheet rounded Nov 10 session 2 by +0.01)
    expect(byDate['11月20日'].endPosition).toBe(23016.5);

    expect(byDate['11月28日'].dailyTotalProfit).toBe(73.92);
    expect(byDate['11月28日'].endPosition).toBe(24717.21);
  });

  it('matches 12,000 & 16,000 Promoter (3-session) and Partner (4-session) sequential compounding', () => {
    const wb = createSeedWorkbook();

    const p12 = computeTierSheet(wb, 'plan-12000', 'promoter');
    const p12ByDate = Object.fromEntries(p12.rows.map((r) => [r.dateLabel, r]));
    expect(p12ByDate['11月1日'].startPosition).toBe(38200);
    expect(p12ByDate['11月1日'].dailyTotalProfit).toBe(363.64);
    expect(p12ByDate['11月1日'].endPosition).toBe(38563.64);
    expect(p12ByDate['11月2日'].dailyTotalProfit).toBe(842.86);
    expect(p12ByDate['11月2日'].endPosition).toBe(39406.5);
    expect(p12ByDate['11月6日'].dailyTotalProfit).toBe(897.24);
    expect(p12ByDate['11月6日'].endPosition).toBe(18923.61);
    expect(p12ByDate['11月7日'].dailyTotalProfit).toBe(191.52);
    expect(p12ByDate['11月7日'].endPosition).toBe(19115.13);

    const k12 = computeTierSheet(wb, 'plan-12000', 'partner');
    const k12ByDate = Object.fromEntries(k12.rows.map((r) => [r.dateLabel, r]));
    expect(k12ByDate['11月1日'].startPosition).toBe(49600);
    expect(k12ByDate['11月1日'].dailyTotalProfit).toBe(472.16);
    expect(k12ByDate['11月1日'].endPosition).toBe(50072.16);
    expect(k12ByDate['11月2日'].sessions[3].profit).toBe(317.23);
    expect(k12ByDate['11月2日'].dailyTotalProfit).toBe(1411.63);
    expect(k12ByDate['11月2日'].endPosition).toBe(51483.79);
    expect(k12ByDate['11月6日'].endPosition).toBe(33528.26);
    expect(k12ByDate['11月7日'].dailyTotalProfit).toBe(339.34);
    expect(k12ByDate['11月7日'].endPosition).toBe(33867.6);

    const p16 = computeTierSheet(wb, 'plan-16000', 'promoter');
    const p16ByDate = Object.fromEntries(p16.rows.map((r) => [r.dateLabel, r]));
    expect(p16ByDate['11月1日'].startPosition).toBe(51000);
    expect(p16ByDate['11月1日'].dailyTotalProfit).toBe(485.49);
    expect(p16ByDate['11月6日'].endPosition).toBe(25306.44);
    expect(p16ByDate['11月7日'].dailyTotalProfit).toBe(256.12);

    const k16 = computeTierSheet(wb, 'plan-16000', 'partner');
    const k16ByDate = Object.fromEntries(k16.rows.map((r) => [r.dateLabel, r]));
    expect(k16ByDate['11月1日'].startPosition).toBe(68600);
    expect(k16ByDate['11月1日'].dailyTotalProfit).toBe(653.03);
    expect(k16ByDate['11月6日'].endPosition).toBe(47565.36);
    expect(k16ByDate['11月7日'].dailyTotalProfit).toBe(481.41);
    expect(k16ByDate['11月7日'].endPosition).toBe(48046.77);
  });

  it('cascades recalculations automatically when principal or daily rate changes', () => {
    const wb = createSeedWorkbook();
    const before = computeTierSheet(wb, 'plan-12000', 'regular');
    wb.plans[0].basePrincipal = 20000;
    const afterPrincipal = computeTierSheet(wb, 'plan-12000', 'regular');
    expect(afterPrincipal.rows[0].startPosition).toBe(44000);
    expect(afterPrincipal.summary.latestPosition).toBeGreaterThan(
      before.summary.latestPosition,
    );

    // Editing a shared market rate cascades across ALL plans & tiers
    wb.marketRows[28].weekendBonusRate = 0.7;
    wb.marketRows[28].weekendFinanceRate = 0.3;
    const regNov29 = computeTierSheet(wb, 'plan-12000', 'regular').rows[28];
    const partNov29 = computeTierSheet(wb, 'plan-16000', 'partner').rows[28];
    expect(regNov29.dailyTotalProfit).not.toBeNull();
    expect(partNov29.dailyTotalProfit).not.toBeNull();
    expect(partNov29.dailyTotalProfit!).toBeGreaterThan(regNov29.dailyTotalProfit!);
  });
});
