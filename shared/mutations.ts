import {
  buildPlanLeverageNotes,
  createMonthSheet,
  formatMonthId,
  getDaysInMonth,
  normalizeWorkbook,
  resolveMonthSheet,
  syncLegacyWorkbookMirrors,
} from './seedData.ts';
import {
  TIER_METAS,
  type DailyMarketRow,
  type MonthSheet,
  type MonthStartMode,
  type PrincipalPlan,
  type RoundingMode,
  type RowType,
  type TierId,
  type WorkbookState,
} from './types.ts';

const VALID_TIERS = new Set<TierId>(['regular', 'promoter', 'partner']);

export function parseNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) {
    throw new Error('数值格式无效');
  }
  return num;
}

export function parseFiniteNumber(val: unknown, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num)) {
    throw new Error('数值格式无效');
  }
  return num;
}

/**
 * Infer the next calendar date label respecting real days-in-month
 * (e.g. 11月30日 -> 12月1日, never 11月31日).
 */
export function inferNextDateLabel(
  rows: DailyMarketRow[],
  year = 2026,
  defaultMonth = 11,
): string {
  if (rows.length === 0) return `${defaultMonth}月1日`;
  const last = rows[rows.length - 1].dateLabel;
  const match = last.match(/^(\d+)月(\d+)日$/);
  if (match) {
    const month = Math.min(12, Math.max(1, Number(match[1])));
    const day = Number(match[2]);
    const maxDay = getDaysInMonth(year, month);
    if (day < maxDay) return `${month}月${day + 1}日`;
    return `${month === 12 ? 1 : month + 1}月1日`;
  }
  return `第${rows.length + 1}天`;
}

function ensureDraftNormalized(draft: WorkbookState): MonthSheet[] {
  if (!Array.isArray(draft.months) || draft.months.length === 0) {
    const normalized = normalizeWorkbook(draft);
    draft.schemaVersion = 2;
    draft.defaultMonthId = normalized.defaultMonthId;
    draft.months = normalized.months;
  }
  return draft.months!;
}

function getTargetMonth(draft: WorkbookState, monthId?: string): MonthSheet {
  ensureDraftNormalized(draft);
  return resolveMonthSheet(draft, monthId);
}

export interface MarketRowPatchPayload {
  monthId?: string;
  dateLabel?: string;
  rowType?: RowType;
  sessionIndex?: number;
  asset?: string;
  rate?: number | null;
  isLossComp?: boolean;
  weekendBonusRate?: number | null;
  weekendBonusLossComp?: boolean;
  weekendFinanceRate?: number | null;
}

export function applyMarketRowPatch(
  draft: WorkbookState,
  rowId: string,
  payload: MarketRowPatchPayload,
): { summary: string; monthId: string; changedField: string } {
  const month = getTargetMonth(draft, payload.monthId);
  const row = month.marketRows.find((r) => r.id === rowId);
  if (!row) throw new Error('未找到该日期行');

  const changes: string[] = [];
  let changedField = 'market';

  if (typeof payload.dateLabel === 'string') {
    const trimmed = payload.dateLabel.trim();
    if (trimmed) {
      row.dateLabel = trimmed;
      changes.push(`日期 → ${trimmed}`);
      changedField = 'dateLabel';
    }
  }

  if (payload.rowType === 'trading' || payload.rowType === 'weekend') {
    row.rowType = payload.rowType;
    if (row.rowType === 'weekend' && row.weekendFinanceRate === null) {
      row.weekendFinanceRate = 0.3;
    }
    changes.push(row.rowType === 'weekend' ? '切换周末理财日' : '切换交易日');
    changedField = 'rowType';
  }

  if (typeof payload.sessionIndex === 'number') {
    const idx = payload.sessionIndex;
    if (!Number.isInteger(idx) || idx < 0 || idx > 3) {
      throw new Error('Invalid sessionIndex');
    }
    const target = row.sessions[idx];
    if (typeof payload.asset === 'string') {
      target.asset = payload.asset.trim();
      changes.push(`第${idx + 1}期品种 → ${target.asset || '空'}`);
      changedField = `session-${idx}-asset`;
    }
    if ('rate' in payload) {
      target.rate = parseNullableNumber(payload.rate);
      changes.push(
        `第${idx + 1}期涨幅 → ${target.rate === null ? '空' : `${target.rate}%`}`,
      );
      changedField = `session-${idx}-rate`;
    }
    if (typeof payload.isLossComp === 'boolean') {
      target.isLossComp = payload.isLossComp;
      changes.push(`第${idx + 1}期${payload.isLossComp ? '标记亏损补' : '取消亏损补'}`);
      changedField = `session-${idx}-loss`;
    }
  }

  if ('weekendBonusRate' in payload) {
    row.weekendBonusRate = parseNullableNumber(payload.weekendBonusRate);
    changes.push(
      `周末增值利率 → ${row.weekendBonusRate === null ? '空' : `${row.weekendBonusRate}%`}`,
    );
    changedField = 'weekendBonusRate';
  }

  if (typeof payload.weekendBonusLossComp === 'boolean') {
    row.weekendBonusLossComp = payload.weekendBonusLossComp;
    changes.push(payload.weekendBonusLossComp ? '周末增值标记亏损补' : '取消周末增值亏损补');
    changedField = 'weekendBonusLossComp';
  }

  if ('weekendFinanceRate' in payload) {
    row.weekendFinanceRate = parseNullableNumber(payload.weekendFinanceRate);
    changes.push(
      `周末理财利率 → ${row.weekendFinanceRate === null ? '空' : `${row.weekendFinanceRate}%`}`,
    );
    changedField = 'weekendFinanceRate';
  }

  syncLegacyWorkbookMirrors(draft);
  return {
    monthId: month.id,
    changedField,
    summary: `[${month.monthLabel}] ${row.dateLabel} ${changes.join('，') || '更新行情'}`,
  };
}

export function applyAddRow(
  draft: WorkbookState,
  payload: { monthId?: string; dateLabel?: string; rowType?: RowType },
): { summary: string; monthId: string; createdRowId: string; createdDate: string } {
  const month = getTargetMonth(draft, payload.monthId);
  const rowType: RowType = payload.rowType === 'weekend' ? 'weekend' : 'trading';
  const createdRowId = `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${month.marketRows.length + 1}`;
  const createdDate =
    typeof payload.dateLabel === 'string' && payload.dateLabel.trim()
      ? payload.dateLabel.trim()
      : inferNextDateLabel(month.marketRows, month.year, month.month);

  month.marketRows.push({
    id: createdRowId,
    dateLabel: createdDate,
    rowType,
    sessions: [
      { asset: '', rate: null, isLossComp: false },
      { asset: '', rate: null, isLossComp: false },
      { asset: '', rate: null, isLossComp: false },
      { asset: '', rate: null, isLossComp: false },
    ],
    weekendBonusRate: null,
    weekendBonusLossComp: false,
    weekendFinanceRate: rowType === 'weekend' ? 0.3 : null,
  });

  syncLegacyWorkbookMirrors(draft);
  return {
    monthId: month.id,
    createdRowId,
    createdDate,
    summary: `[${month.monthLabel}] 新增日期行 ${createdDate}`,
  };
}

export function applyDeleteRow(
  draft: WorkbookState,
  rowId: string,
  monthId?: string,
): { summary: string; monthId: string } {
  const month = getTargetMonth(draft, monthId);
  if (month.marketRows.length <= 1) {
    throw new Error('至少保留一行日期记录');
  }
  const idx = month.marketRows.findIndex((r) => r.id === rowId);
  if (idx === -1) throw new Error('未找到该日期行');

  const removedDate = month.marketRows[idx].dateLabel;
  month.marketRows.splice(idx, 1);
  for (const plan of month.plans) {
    for (const tierKey of Object.keys(plan.tiers) as TierId[]) {
      delete plan.tiers[tierKey].rowNotes[rowId];
    }
  }

  syncLegacyWorkbookMirrors(draft);
  return {
    monthId: month.id,
    summary: `[${month.monthLabel}] 删除日期行 ${removedDate}`,
  };
}

export interface PlanPatchPayload {
  monthId?: string;
  name?: string;
  basePrincipal?: number;
  tierId?: TierId;
  titleOverride?: string;
  rowId?: string;
  openingAdjustment?: number;
  closingAdjustment?: number;
  remark?: string;
}

export function applyPlanPatch(
  draft: WorkbookState,
  planId: string,
  payload: PlanPatchPayload,
): {
  summary: string;
  monthId: string;
  changedField: string;
  changedTierId?: TierId;
  changedRowId?: string;
} {
  const month = getTargetMonth(draft, payload.monthId);
  const plan = month.plans.find((p) => p.id === planId);
  if (!plan) throw new Error('未找到本金方案');

  let summary = `[${month.monthLabel}] 更新 ${plan.name}`;
  let changedField = 'plan';
  let changedTierId: TierId | undefined;
  let changedRowId: string | undefined;

  if (typeof payload.name === 'string' && payload.name.trim()) {
    plan.name = payload.name.trim();
    summary = `[${month.monthLabel}] 修改方案名称 → ${plan.name}`;
  }

  if ('basePrincipal' in payload) {
    const val = parseFiniteNumber(payload.basePrincipal, plan.basePrincipal);
    if (val < 0) throw new Error('初始本金不能为负数');
    plan.basePrincipal = Math.round(val * 100) / 100;
    changedField = 'basePrincipal';
    summary = `[${month.monthLabel}] 修改 ${plan.name} 初始本金 → ${plan.basePrincipal}`;
  }

  if (typeof payload.tierId === 'string') {
    if (!VALID_TIERS.has(payload.tierId as TierId)) {
      throw new Error('Invalid tierId');
    }
    const tierId = payload.tierId as TierId;
    changedTierId = tierId;
    const tierCfg = plan.tiers[tierId];

    if ('titleOverride' in payload) {
      tierCfg.titleOverride =
        typeof payload.titleOverride === 'string' ? payload.titleOverride.trim() : '';
      changedField = 'title';
      summary = `[${month.monthLabel}] 修改 ${plan.name}【${TIER_METAS[tierId].label}】标题`;
    }

    if (typeof payload.rowId === 'string') {
      changedRowId = payload.rowId;
      changedField = 'remark';
      const existing = tierCfg.rowNotes[payload.rowId] ?? {};
      const nextNote = { ...existing };

      if ('openingAdjustment' in payload) {
        const v = parseFiniteNumber(payload.openingAdjustment, 0);
        nextNote.openingAdjustment = v === 0 ? undefined : Math.round(v * 100) / 100;
      }
      if ('closingAdjustment' in payload) {
        const v = parseFiniteNumber(payload.closingAdjustment, 0);
        nextNote.closingAdjustment = v === 0 ? undefined : Math.round(v * 100) / 100;
      }
      if ('remark' in payload) {
        const txt = typeof payload.remark === 'string' ? payload.remark.trim() : '';
        nextNote.remark = txt || undefined;
      }

      if (
        nextNote.openingAdjustment === undefined &&
        nextNote.closingAdjustment === undefined &&
        nextNote.remark === undefined
      ) {
        delete tierCfg.rowNotes[payload.rowId];
      } else {
        tierCfg.rowNotes[payload.rowId] = nextNote;
      }
      summary = `[${month.monthLabel}] 更新 ${plan.name}【${TIER_METAS[tierId].label}】备注/资金变动`;
    }
  }

  syncLegacyWorkbookMirrors(draft);
  return {
    summary,
    monthId: month.id,
    changedField,
    changedTierId,
    changedRowId,
  };
}

export interface AddPlanPayload {
  monthId?: string;
  name?: string;
  basePrincipal: number;
  autoLeverage2x?: boolean;
  promoterReward?: number;
  partnerReward?: number;
}

export function applyAddPlan(
  draft: WorkbookState,
  payload: AddPlanPayload,
): { summary: string; monthId: string; createdPlanId: string; planName: string } {
  const month = getTargetMonth(draft, payload.monthId);
  const basePrincipal = parseFiniteNumber(payload.basePrincipal, -1);
  if (basePrincipal <= 0) throw new Error('初始本金必须大于 0');

  const roundedBase = Math.round(basePrincipal * 100) / 100;
  const includeLeverage = payload.autoLeverage2x !== false;
  const promoterReward = parseFiniteNumber(payload.promoterReward, 0);
  const partnerReward = parseFiniteNumber(payload.partnerReward, 0);
  const planName =
    typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim()
      : `${roundedBase.toLocaleString('en-US')} 本金方案`;

  const createdPlanId = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const notes = buildPlanLeverageNotes(month.marketRows, roundedBase, {
    includeLeverage,
    promoterReward,
    partnerReward,
  });

  const newPlan: PrincipalPlan = {
    id: createdPlanId,
    name: planName,
    basePrincipal: roundedBase,
    tiers: {
      regular: { rowNotes: notes.regular },
      promoter: { rowNotes: notes.promoter },
      partner: { rowNotes: notes.partner },
    },
  };

  month.plans.push(newPlan);
  syncLegacyWorkbookMirrors(draft);

  return {
    monthId: month.id,
    createdPlanId,
    planName,
    summary: `[${month.monthLabel}] 新增本金方案 ${planName}`,
  };
}

export function applyDeletePlan(
  draft: WorkbookState,
  planId: string,
  monthId?: string,
): { summary: string; monthId: string; removedName: string } {
  const month = getTargetMonth(draft, monthId);
  if (month.plans.length <= 1) {
    throw new Error('至少保留一个本金方案');
  }
  const idx = month.plans.findIndex((p) => p.id === planId);
  if (idx === -1) throw new Error('未找到方案');
  const removedName = month.plans[idx].name;
  month.plans.splice(idx, 1);

  syncLegacyWorkbookMirrors(draft);
  return {
    monthId: month.id,
    removedName,
    summary: `[${month.monthLabel}] 删除本金方案 ${removedName}`,
  };
}

export interface AddMonthPayload {
  year: number;
  month: number;
  monthLabel?: string;
  startMode?: MonthStartMode;
  carryoverFromMonthId?: string;
  includeLeverage?: boolean;
  copyPlansFromMonthId?: string;
}

export function applyAddMonth(
  draft: WorkbookState,
  payload: AddMonthPayload,
): { summary: string; createdMonthId: string; monthLabel: string } {
  const months = ensureDraftNormalized(draft);
  const year = Math.trunc(parseFiniteNumber(payload.year, 2026));
  const monthNum = Math.trunc(parseFiniteNumber(payload.month, 12));
  if (year < 2020 || year > 2100 || monthNum < 1 || monthNum > 12) {
    throw new Error('年月格式无效');
  }

  const targetId = formatMonthId(year, monthNum);
  if (months.some((m) => m.id === targetId)) {
    throw new Error(`${year}年${monthNum}月表格已存在`);
  }

  const templateSource =
    (payload.copyPlansFromMonthId
      ? months.find((m) => m.id === payload.copyPlansFromMonthId)
      : undefined) ?? months[months.length - 1];

  const startMode: MonthStartMode = payload.startMode === 'carryover' ? 'carryover' : 'fresh';
  const carryoverFrom =
    startMode === 'carryover'
      ? payload.carryoverFromMonthId || templateSource?.id
      : undefined;

  const created = createMonthSheet({
    year,
    month: monthNum,
    monthLabel: payload.monthLabel,
    startMode,
    carryoverFromMonthId: carryoverFrom,
    includeLeverage: startMode === 'fresh' ? payload.includeLeverage !== false : false,
    sourcePlans: templateSource?.plans,
  });

  months.push(created);
  months.sort((a, b) => a.year * 100 + a.month - (b.year * 100 + b.month));
  syncLegacyWorkbookMirrors(draft);

  return {
    createdMonthId: created.id,
    monthLabel: created.monthLabel,
    summary: `新增 ${created.year}年${created.month}月 独立表格（${created.marketRows.length} 天）`,
  };
}

export interface UpdateMonthPayload {
  monthLabel?: string;
  startMode?: MonthStartMode;
  carryoverFromMonthId?: string;
  includeLeverage?: boolean;
}

export function applyUpdateMonth(
  draft: WorkbookState,
  monthId: string,
  payload: UpdateMonthPayload,
): { summary: string; monthId: string } {
  const months = ensureDraftNormalized(draft);
  const month = months.find((m) => m.id === monthId);
  if (!month) throw new Error('未找到该月份');

  const parts: string[] = [];

  if (typeof payload.monthLabel === 'string' && payload.monthLabel.trim()) {
    month.monthLabel = payload.monthLabel.trim();
    parts.push(`月份名称 → ${month.monthLabel}`);
  }

  if (payload.startMode === 'fresh' || payload.startMode === 'carryover') {
    month.startMode = payload.startMode;
    month.carryoverFromMonthId =
      payload.startMode === 'carryover' ? payload.carryoverFromMonthId : undefined;
    parts.push(
      payload.startMode === 'carryover' ? '切换为承接上月底仓位' : '切换为独立本金重新起算',
    );
  }

  if (typeof payload.includeLeverage === 'boolean') {
    for (const plan of month.plans) {
      const notes = buildPlanLeverageNotes(month.marketRows, plan.basePrincipal, {
        includeLeverage: payload.includeLeverage,
      });
      plan.tiers.regular.rowNotes = notes.regular;
      plan.tiers.promoter.rowNotes = notes.promoter;
      plan.tiers.partner.rowNotes = notes.partner;
    }
    parts.push(
      payload.includeLeverage ? '应用首日2倍增配与第6天收回模板' : '切换为纯本金（清空首日增配）',
    );
  }

  syncLegacyWorkbookMirrors(draft);
  return {
    monthId: month.id,
    summary: `[${month.monthLabel}] ${parts.join('，') || '更新月份配置'}`,
  };
}

export function applyDeleteMonth(
  draft: WorkbookState,
  monthId: string,
): { summary: string; removedMonthLabel: string } {
  const months = ensureDraftNormalized(draft);
  if (months.length <= 1) {
    throw new Error('至少保留一个月份表格');
  }
  const idx = months.findIndex((m) => m.id === monthId);
  if (idx === -1) throw new Error('未找到该月份');

  const removed = months[idx];
  months.splice(idx, 1);
  for (const remaining of months) {
    if (remaining.carryoverFromMonthId === monthId) {
      remaining.startMode = 'fresh';
      remaining.carryoverFromMonthId = undefined;
    }
  }
  if (draft.defaultMonthId === monthId) {
    draft.defaultMonthId = months[0].id;
  }
  syncLegacyWorkbookMirrors(draft);

  return {
    removedMonthLabel: removed.monthLabel,
    summary: `删除 ${removed.year}年${removed.month}月 表格`,
  };
}

export function applySettingsPatch(
  draft: WorkbookState,
  payload: {
    brandPrefix?: string;
    monthLabel?: string;
    roundingMode?: RoundingMode;
    defaultMonthId?: string;
  },
): { summary: string } {
  const months = ensureDraftNormalized(draft);
  if (typeof payload.brandPrefix === 'string' && payload.brandPrefix.trim()) {
    draft.brandPrefix = payload.brandPrefix.trim();
  }
  if (typeof payload.monthLabel === 'string' && payload.monthLabel.trim()) {
    const primary = resolveMonthSheet(draft);
    primary.monthLabel = payload.monthLabel.trim();
  }
  if (payload.roundingMode === 'trunc' || payload.roundingMode === 'round') {
    draft.roundingMode = payload.roundingMode;
  }
  if (
    typeof payload.defaultMonthId === 'string' &&
    months.some((m) => m.id === payload.defaultMonthId)
  ) {
    draft.defaultMonthId = payload.defaultMonthId;
  }

  syncLegacyWorkbookMirrors(draft);
  return { summary: '更新全局表格设置' };
}

export function applySnapshotReplace(
  draft: WorkbookState,
  nextWb: WorkbookState,
  summary?: string,
): { summary: string } {
  const hasMonths = Array.isArray(nextWb?.months) && nextWb.months.length > 0;
  const hasLegacy = Array.isArray(nextWb?.marketRows) && Array.isArray(nextWb?.plans);
  if (!nextWb || (!hasMonths && !hasLegacy)) {
    throw new Error('无效的工作簿快照格式');
  }

  const normalized = normalizeWorkbook(structuredClone(nextWb));
  draft.schemaVersion = 2;
  draft.brandPrefix = normalized.brandPrefix;
  draft.monthLabel = normalized.monthLabel;
  draft.roundingMode = normalized.roundingMode;
  draft.defaultMonthId = normalized.defaultMonthId;
  draft.months = normalized.months;
  draft.marketRows = normalized.marketRows;
  draft.plans = normalized.plans;

  return {
    summary: summary?.trim() || '撤销/恢复表格操作',
  };
}
