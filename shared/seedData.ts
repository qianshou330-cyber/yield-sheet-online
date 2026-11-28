import type { DailyMarketRow, SessionOrder, WorkbookState } from './types.ts';

function s(asset: string, rate: number | null, isLossComp = false): SessionOrder {
  return { asset, rate, isLossComp };
}

function tradingRow(
  id: string,
  dateLabel: string,
  sessions: [SessionOrder, SessionOrder, SessionOrder, SessionOrder],
): DailyMarketRow {
  return {
    id,
    dateLabel,
    rowType: 'trading',
    sessions,
    weekendBonusRate: null,
    weekendBonusLossComp: false,
    weekendFinanceRate: null,
  };
}

function weekendRow(
  id: string,
  dateLabel: string,
  weekendBonusRate: number | null,
  weekendFinanceRate: number | null,
  weekendBonusLossComp = false,
): DailyMarketRow {
  return {
    id,
    dateLabel,
    rowType: 'weekend',
    sessions: [s('', null), s('', null), s('', null), s('', null)],
    weekendBonusRate,
    weekendBonusLossComp,
    weekendFinanceRate,
  };
}

export function createSeedWorkbook(): WorkbookState {
  const marketRows: DailyMarketRow[] = [
    weekendRow('nov-01', '11月1日', 0.65, 0.3, false),
    tradingRow('nov-02', '11月2日', [
      s('螺纹钢期货', 0.76),
      s('铂金', 0.77),
      s('白银', 0.64),
      s('黄金', 0.62),
    ]),
    tradingRow('nov-03', '11月3日', [
      s('白银（XAG）', 0.75),
      s('铂金', 0.76),
      s('黄金现货', 0.63),
      s('铜', 0.62),
    ]),
    tradingRow('nov-04', '11月4日', [
      s('铝', 0.77),
      s('铂金', 0.75),
      s('胶合板', 0.62),
      s('黄金现货', 0.65),
    ]),
    tradingRow('nov-05', '11月5日', [
      s('螺纹钢期货', 0.78),
      s('铂金', 0.74),
      s('白银（XAG）', 0.66),
      s('黄金', 0.64),
    ]),
    tradingRow('nov-06', '11月6日', [
      s('白银', 0.73),
      s('黄金现货', 0.76),
      s('铝', 0.63),
      s('微型黄金', 0.65),
    ]),
    weekendRow('nov-07', '11月7日', 0.71, 0.3, false),
    weekendRow('nov-08', '11月8日', 0.63, 0.3, false),
    tradingRow('nov-09', '11月9日', [
      s('铂金', 0.73),
      s('螺纹钢期货', 0.74),
      s('铜', 0.64),
      s('白银（XAG）', 0.65),
    ]),
    tradingRow('nov-10', '11月10日', [
      s('微型黄金', 0.73),
      s('铂金', 0.72),
      s('黄金', 0.63),
      s('国际铜主连', 0.62),
    ]),
    tradingRow('nov-11', '11月11日', [
      s('铂金', 0.71),
      s('螺纹钢期货', 0.73),
      s('白银（XAG）', 0.64),
      s('黄金', 0.65),
    ]),
    tradingRow('nov-12', '11月12日', [
      s('黄金现货', 0.67),
      s('铂金', 0.72),
      s('铜', 0.61),
      s('锡', 0.63),
    ]),
    tradingRow('nov-13', '11月13日', [
      s('锌', 0.67),
      s('铂金', 0.63),
      s('黄金', 0.66),
      s('钯金', 0.65),
    ]),
    weekendRow('nov-14', '11月14日', 0.5, 0.3, true),
    weekendRow('nov-15', '11月15日', 0.69, 0.3, false),
    tradingRow('nov-16', '11月16日', [
      s('黄金现货', 0.65),
      s('铂金', 0.66),
      s('白银', 0.63),
      s('胶合板', 0.62),
    ]),
    tradingRow('nov-17', '11月17日', [
      s('螺纹钢期货', 0.62),
      s('黄金现货', 0.61),
      s('铜', 0.62),
      s('国际铜主连', 0.63),
    ]),
    tradingRow('nov-18', '11月18日', [
      s('黄金', 0.66),
      s('铂金', 0.62),
      s('白银（XAG）', 0.72),
      s('钯金', 0.68),
    ]),
    tradingRow('nov-19', '11月19日', [
      s('黄金现货', 0.66),
      s('铝', 0.61),
      s('微型黄金', 0.63),
      s('铂金', 0.64),
    ]),
    tradingRow('nov-20', '11月20日', [
      s('螺纹钢期货', 0.5, true),
      s('黄金现货', 0.68),
      s('白银', 0.59),
      s('胶合板', 0.68),
    ]),
    weekendRow('nov-21', '11月21日', 0.5, 0.3, true),
    weekendRow('nov-22', '11月22日', 0.5, 0.3, true),
    tradingRow('nov-23', '11月23日', [
      s('黄金现货', 0.66),
      s('螺纹钢期货', 0.62),
      s('白银', 0.65),
      s('铝', 0.64),
    ]),
    tradingRow('nov-24', '11月24日', [
      s('锡', 0.59),
      s('铂金', 0.73),
      s('胶合板', 0.62),
      s('白银（XAG）', 0.63),
    ]),
    tradingRow('nov-25', '11月25日', [
      s('白银', 0.58),
      s('铂金', 0.68),
      s('黄金', 0.59),
      s('微型黄金', 0.55),
    ]),
    tradingRow('nov-26', '11月26日', [
      s('胶合板', 0.59),
      s('国际铜主连', 0.64),
      s('白银（XAG）', 0.69),
      s('锡', 0.75),
    ]),
    tradingRow('nov-27', '11月27日', [
      s('黄金', 0.59),
      s('铝', 0.57),
      s('锡', 0.67),
      s('微型黄金', 0.64),
    ]),
    weekendRow('nov-28', '11月28日', 0.65, 0.3, false),
    weekendRow('nov-29', '11月29日', null, null, false),
    tradingRow('nov-30', '11月30日', [
      s('', null),
      s('', null),
      s('', null),
      s('', null),
    ]),
  ];

  return {
    brandPrefix: 'Allin未来贵金属板块',
    monthLabel: '11月',
    roundingMode: 'trunc',
    marketRows,
    plans: [
      {
        id: 'plan-12000',
        name: '12,000 本金方案',
        basePrincipal: 12000,
        tiers: {
          regular: {
            rowNotes: {
              'nov-01': { openingAdjustment: 24000, remark: '增配金额24000' },
              'nov-06': { closingAdjustment: -24000, remark: '收回增配金额24000' },
            },
          },
          promoter: {
            rowNotes: {
              'nov-01': {
                openingAdjustment: 26200,
                remark: '增配金额24000+推荐奖励2200',
              },
              'nov-06': { closingAdjustment: -24000, remark: '收回增配金额24000' },
            },
          },
          partner: {
            rowNotes: {
              'nov-01': {
                openingAdjustment: 37600,
                remark: '增配金额24000+当月分享5人推荐奖励共13600',
              },
              'nov-06': { closingAdjustment: -24000, remark: '收回增配金额24000' },
            },
          },
        },
      },
      {
        id: 'plan-16000',
        name: '16,000 本金方案',
        basePrincipal: 16000,
        tiers: {
          regular: {
            rowNotes: {
              'nov-01': { openingAdjustment: 32000, remark: '增配金额32000' },
              'nov-06': { closingAdjustment: -32000, remark: '收回增配金额32000' },
            },
          },
          promoter: {
            rowNotes: {
              'nov-01': {
                openingAdjustment: 35000,
                remark: '增配金额32000+推荐奖励3000',
              },
              'nov-06': { closingAdjustment: -32000, remark: '收回增配金额32000' },
            },
          },
          partner: {
            rowNotes: {
              'nov-01': {
                openingAdjustment: 52600,
                remark: '增配金额32000+当月分享5人推荐奖励共20600',
              },
              'nov-06': { closingAdjustment: -32000, remark: '收回增配金额32000' },
            },
          },
        },
      },
    ],
  };
}
