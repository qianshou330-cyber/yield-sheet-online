export type TierId = 'regular' | 'promoter' | 'partner';
export type RowType = 'trading' | 'weekend';
export type RoundingMode = 'trunc' | 'round';
export type NumberFormatMode = 'standard' | 'compact';
export type TableAlignMode = 'center' | 'right';
export type MonthStartMode = 'fresh' | 'carryover';
export type RealtimeTransport = 'ws' | 'sse' | 'none';

export interface TierMeta {
  id: TierId;
  label: string;
  shortLabel: string;
  badge: string;
  sessionCount: 2 | 3 | 4;
  hasWeekendBonus: boolean;
  sessionHeaders: string[];
  sessionShortHeaders: string[];
}

export const TIER_METAS: Record<TierId, TierMeta> = {
  regular: {
    id: 'regular',
    label: '普通成员',
    shortLabel: '普通成员 · 2期',
    badge: '一天2期订单',
    sessionCount: 2,
    hasWeekendBonus: false,
    sessionHeaders: ['下午1点基础单涨幅', '晚上7点基础单涨幅'],
    sessionShortHeaders: ['下午1点基础单', '晚上7点基础单'],
  },
  promoter: {
    id: 'promoter',
    label: '推广成员',
    shortLabel: '推广成员 · 3期',
    badge: '一天3期订单',
    sessionCount: 3,
    hasWeekendBonus: true,
    sessionHeaders: ['下午1点基础单涨幅', '晚上7点基础单涨幅', '晚上8点增值单涨幅'],
    sessionShortHeaders: ['下午1点基础单', '晚上7点基础单', '晚上8点增值单'],
  },
  partner: {
    id: 'partner',
    label: '合伙人',
    shortLabel: '合伙人 · 4期',
    badge: '一天4期订单',
    sessionCount: 4,
    hasWeekendBonus: true,
    sessionHeaders: [
      '下午1点基础单涨幅',
      '晚上7点基础单涨幅',
      '晚上8点增值单涨幅',
      '晚上9点增值单涨幅',
    ],
    sessionShortHeaders: [
      '下午1点基础单',
      '晚上7点基础单',
      '晚上8点增值单',
      '晚上9点增值单',
    ],
  },
};

export const TIER_ORDER: TierId[] = ['regular', 'promoter', 'partner'];

export const ASSET_SUGGESTIONS: string[] = [
  '黄金现货',
  '黄金',
  '微型黄金',
  '白银',
  '白银（XAG）',
  '铂金',
  '钯金',
  '螺纹钢期货',
  '铝',
  '铜',
  '国际铜主连',
  '锌',
  '锡',
  '胶合板',
];

export interface SessionOrder {
  asset: string;
  rate: number | null;
  isLossComp?: boolean;
}

export interface DailyMarketRow {
  id: string;
  dateLabel: string;
  rowType: RowType;
  sessions: [SessionOrder, SessionOrder, SessionOrder, SessionOrder];
  weekendBonusRate: number | null;
  weekendBonusLossComp?: boolean;
  weekendFinanceRate: number | null;
}

export interface RowCapitalNote {
  openingAdjustment?: number;
  closingAdjustment?: number;
  remark?: string;
}

export interface TierPlanConfig {
  titleOverride?: string;
  rowNotes: Record<string, RowCapitalNote>;
}

export interface PrincipalPlan {
  id: string;
  name: string;
  basePrincipal: number;
  tiers: Record<TierId, TierPlanConfig>;
}

export interface MonthSheet {
  id: string;
  year: number;
  month: number;
  monthLabel: string;
  startMode: MonthStartMode;
  carryoverFromMonthId?: string;
  marketRows: DailyMarketRow[];
  plans: PrincipalPlan[];
}

export interface WorkbookState {
  schemaVersion?: 2;
  brandPrefix: string;
  monthLabel: string;
  roundingMode: RoundingMode;
  defaultMonthId?: string;
  months?: MonthSheet[];
  marketRows: DailyMarketRow[];
  plans: PrincipalPlan[];
}

export interface ComputedSessionResult {
  asset: string;
  rate: number | null;
  isLossComp: boolean;
  profit: number | null;
  positionAfter: number | null;
}

export interface ComputedRowResult {
  id: string;
  dateLabel: string;
  rowType: RowType;
  startPosition: number;
  openingAdjustment: number;
  closingAdjustment: number;
  remark: string;
  sessions: ComputedSessionResult[];
  weekendBonusRate: number | null;
  weekendBonusLossComp: boolean;
  weekendFinanceRate: number | null;
  weekendBonusProfit: number | null;
  weekendFinanceProfit: number | null;
  dailyTotalProfit: number | null;
  endPosition: number;
  hasAnyData: boolean;
}

export interface ComputedSheetSummary {
  basePrincipal: number;
  initialStartPosition: number;
  latestPosition: number;
  totalProfit: number;
  netCapitalAdjusted: number;
  totalReturnRate: number;
  filledDays: number;
  totalDays: number;
  avgDailyProfit: number;
}

export interface ComputedTierSheet {
  monthId: string;
  monthLabel: string;
  planId: string;
  tierId: TierId;
  meta: TierMeta;
  title: string;
  rows: ComputedRowResult[];
  summary: ComputedSheetSummary;
}

export interface HealthResponse {
  ok: boolean;
  version: number;
  onlineCount: number;
  realtime?: RealtimeTransport;
  storage?: string;
  appVersion?: string;
}

export interface WorkbookSnapshotResponse {
  version: number;
  updatedAt: string;
  onlineCount: number;
  workbook: WorkbookState;
}

export interface HistoryEntry {
  id: number;
  version: number;
  summary: string;
  createdAt: string;
}

export interface SseUpdateEvent {
  type: 'workbook_updated';
  version: number;
  updatedAt: string;
  summary: string;
  clientId?: string;
  changedMonthId?: string;
  changedRowId?: string;
  changedPlanId?: string;
  changedTierId?: TierId;
  changedField?: string;
  workbook: WorkbookState;
}

export interface SsePresenceEvent {
  type: 'presence';
  onlineCount: number;
}
