import type {
  DailyMarketRow,
  MonthSheet,
  MonthStartMode,
  PrincipalPlan,
  RowCapitalNote,
  SessionOrder,
  TierId,
  WorkbookState,
} from './types.ts';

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

  const plans: PrincipalPlan[] = [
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
  ];

  const novMonth: MonthSheet = {
    id: '2026-11',
    year: 2026,
    month: 11,
    monthLabel: '11月',
    startMode: 'fresh',
    marketRows,
    plans,
  };

  const decMonth = createMonthSheet({
    year: 2026,
    month: 12,
    startMode: 'fresh',
    includeLeverage: true,
    sourcePlans: plans,
  });

  return {
    schemaVersion: 2,
    brandPrefix: 'Allin未来贵金属板块',
    monthLabel: novMonth.monthLabel,
    roundingMode: 'trunc',
    defaultMonthId: novMonth.id,
    months: [novMonth, decMonth],
    // Keep legacy mirrors pointing to November references for backward compatibility
    marketRows: novMonth.marketRows,
    plans: novMonth.plans,
  };
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatMonthId(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function formatMonthLabel(year: number, month: number, baseYear = 2026): string {
  return year === baseYear ? `${month}月` : `${year}年${month}月`;
}

export function buildMonthCalendarRows(year: number, month: number): DailyMarketRow[] {
  const days = getDaysInMonth(year, month);
  const mm = String(month).padStart(2, '0');
  const rows: DailyMarketRow[] = [];

  for (let day = 1; day <= days; day += 1) {
    const dd = String(day).padStart(2, '0');
    const id = `${year}-${mm}-${dd}`;
    const dateLabel = `${month}月${day}日`;
    const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (dow === 0 || dow === 6) {
      rows.push(weekendRow(id, dateLabel, null, null, false));
    } else {
      rows.push(
        tradingRow(id, dateLabel, [
          s('', null),
          s('', null),
          s('', null),
          s('', null),
        ]),
      );
    }
  }
  return rows;
}

export function buildPlanLeverageNotes(
  rows: DailyMarketRow[],
  basePrincipal: number,
  options?: {
    includeLeverage?: boolean;
    promoterReward?: number;
    partnerReward?: number;
  },
): Record<TierId, Record<string, RowCapitalNote>> {
  const includeLeverage = options?.includeLeverage !== false;
  const leverage = includeLeverage ? Math.round(basePrincipal * 2 * 100) / 100 : 0;
  const firstRowId = rows[0]?.id;
  const sixthRowId = rows[5]?.id;

  const makeNotes = (reward: number, rewardLabel: string): Record<string, RowCapitalNote> => {
    const notes: Record<string, RowCapitalNote> = {};
    if (firstRowId && (leverage > 0 || reward > 0)) {
      const parts: string[] = [];
      if (leverage > 0) parts.push(`增配金额${leverage}`);
      if (reward > 0) parts.push(`${rewardLabel}${reward}`);
      notes[firstRowId] = {
        openingAdjustment: Math.round((leverage + reward) * 100) / 100,
        remark: parts.join('+'),
      };
    }
    if (sixthRowId && leverage > 0) {
      notes[sixthRowId] = {
        closingAdjustment: -leverage,
        remark: `收回增配金额${leverage}`,
      };
    }
    return notes;
  };

  const defaultPromoterReward =
    options?.promoterReward ?? (basePrincipal === 12000 ? 2200 : basePrincipal === 16000 ? 3000 : 0);
  const defaultPartnerReward =
    options?.partnerReward ?? (basePrincipal === 12000 ? 13600 : basePrincipal === 16000 ? 20600 : 0);

  return {
    regular: makeNotes(0, ''),
    promoter: makeNotes(includeLeverage ? defaultPromoterReward : 0, '推荐奖励'),
    partner: makeNotes(includeLeverage ? defaultPartnerReward : 0, '当月分享5人推荐奖励共'),
  };
}

export function createMonthPlans(
  rows: DailyMarketRow[],
  options?: {
    includeLeverage?: boolean;
    sourcePlans?: PrincipalPlan[];
  },
): PrincipalPlan[] {
  const includeLeverage = options?.includeLeverage !== false;
  const templates =
    options?.sourcePlans && options.sourcePlans.length > 0
      ? options.sourcePlans
      : [
          { id: 'plan-12000', name: '12,000 本金方案', basePrincipal: 12000 },
          { id: 'plan-16000', name: '16,000 本金方案', basePrincipal: 16000 },
        ];

  return templates.map((tpl) => {
    const notes = buildPlanLeverageNotes(rows, tpl.basePrincipal, { includeLeverage });
    return {
      id: tpl.id,
      name: tpl.name,
      basePrincipal: tpl.basePrincipal,
      tiers: {
        regular: { rowNotes: notes.regular },
        promoter: { rowNotes: notes.promoter },
        partner: { rowNotes: notes.partner },
      },
    };
  });
}

export function createMonthSheet(options: {
  year: number;
  month: number;
  monthLabel?: string;
  startMode?: MonthStartMode;
  carryoverFromMonthId?: string;
  includeLeverage?: boolean;
  sourcePlans?: PrincipalPlan[];
}): MonthSheet {
  const { year, month } = options;
  const startMode: MonthStartMode = options.startMode ?? 'fresh';
  const rows = buildMonthCalendarRows(year, month);
  const includeLeverage = startMode === 'fresh' && options.includeLeverage !== false;

  return {
    id: formatMonthId(year, month),
    year,
    month,
    monthLabel: options.monthLabel?.trim() || formatMonthLabel(year, month),
    startMode,
    carryoverFromMonthId: startMode === 'carryover' ? options.carryoverFromMonthId : undefined,
    marketRows: rows,
    plans: createMonthPlans(rows, {
      includeLeverage,
      sourcePlans: options.sourcePlans,
    }),
  };
}

export function syncLegacyWorkbookMirrors(workbook: WorkbookState): WorkbookState {
  const months = workbook.months;
  if (months && months.length > 0) {
    const primary =
      months.find((m) => m.id === workbook.defaultMonthId) ??
      months.find((m) => m.id === '2026-11') ??
      months[0];
    workbook.defaultMonthId = primary.id;
    workbook.monthLabel = primary.monthLabel;
    workbook.marketRows = primary.marketRows;
    workbook.plans = primary.plans;
  }
  return workbook;
}

/**
 * Upgrade legacy single-month snapshots to the canonical multi-month schema (v2)
 * without losing any existing edits, while automatically adding December 2026 if missing.
 */
export function normalizeWorkbook(raw: WorkbookState): WorkbookState {
  if (Array.isArray(raw.months) && raw.months.length > 0) {
    const months = raw.months.map((m, idx) => ({
      id: m.id || `month-${idx + 1}`,
      year: typeof m.year === 'number' && Number.isFinite(m.year) ? m.year : 2026,
      month: typeof m.month === 'number' && Number.isFinite(m.month) ? m.month : 11,
      monthLabel: m.monthLabel || `${m.month || 11}月`,
      startMode: (m.startMode === 'carryover' ? 'carryover' : 'fresh') as MonthStartMode,
      carryoverFromMonthId: m.startMode === 'carryover' ? m.carryoverFromMonthId : undefined,
      marketRows: Array.isArray(m.marketRows) ? m.marketRows : [],
      plans: Array.isArray(m.plans) && m.plans.length > 0 ? m.plans : createMonthPlans(m.marketRows ?? []),
    }));

    const next: WorkbookState = {
      schemaVersion: 2,
      brandPrefix: raw.brandPrefix || 'Allin未来贵金属板块',
      monthLabel: raw.monthLabel || months[0].monthLabel,
      roundingMode: raw.roundingMode === 'round' ? 'round' : 'trunc',
      defaultMonthId: raw.defaultMonthId && months.some((m) => m.id === raw.defaultMonthId)
        ? raw.defaultMonthId
        : months[0].id,
      months,
      marketRows: months[0].marketRows,
      plans: months[0].plans,
    };
    return syncLegacyWorkbookMirrors(next);
  }

  // Legacy single-month snapshot -> wrap existing data as 2026-11 and append blank 2026-12
  const monthMatch = (raw.monthLabel || '').match(/(\d+)月/);
  const legacyMonthNum = monthMatch ? Math.min(12, Math.max(1, Number(monthMatch[1]))) : 11;
  const legacyYear = 2026;
  const legacyId = formatMonthId(legacyYear, legacyMonthNum);
  const legacyRows = Array.isArray(raw.marketRows) ? raw.marketRows : [];
  const legacyPlans =
    Array.isArray(raw.plans) && raw.plans.length > 0 ? raw.plans : createMonthPlans(legacyRows);

  const primaryMonth: MonthSheet = {
    id: legacyId,
    year: legacyYear,
    month: legacyMonthNum,
    monthLabel: raw.monthLabel || `${legacyMonthNum}月`,
    startMode: 'fresh',
    marketRows: legacyRows,
    plans: legacyPlans,
  };

  const months: MonthSheet[] = [primaryMonth];
  if (!months.some((m) => m.id === '2026-12')) {
    months.push(
      createMonthSheet({
        year: 2026,
        month: 12,
        startMode: 'fresh',
        includeLeverage: true,
        sourcePlans: legacyPlans,
      }),
    );
  }

  const upgraded: WorkbookState = {
    schemaVersion: 2,
    brandPrefix: raw.brandPrefix || 'Allin未来贵金属板块',
    monthLabel: primaryMonth.monthLabel,
    roundingMode: raw.roundingMode === 'round' ? 'round' : 'trunc',
    defaultMonthId: primaryMonth.id,
    months,
    marketRows: primaryMonth.marketRows,
    plans: primaryMonth.plans,
  };
  return syncLegacyWorkbookMirrors(upgraded);
}

export function getWorkbookMonths(workbook: WorkbookState): MonthSheet[] {
  if (Array.isArray(workbook.months) && workbook.months.length > 0) {
    return workbook.months;
  }
  return [
    {
      id: '2026-11',
      year: 2026,
      month: 11,
      monthLabel: workbook.monthLabel || '11月',
      startMode: 'fresh',
      marketRows: workbook.marketRows,
      plans: workbook.plans,
    },
  ];
}

export function resolveMonthSheet(workbook: WorkbookState, monthId?: string): MonthSheet {
  const months = getWorkbookMonths(workbook);
  if (monthId) {
    const found = months.find((m) => m.id === monthId);
    if (found) return found;
  }
  if (workbook.defaultMonthId) {
    const def = months.find((m) => m.id === workbook.defaultMonthId);
    if (def) return def;
  }
  return months[0];
}
