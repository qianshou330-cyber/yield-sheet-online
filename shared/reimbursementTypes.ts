export type ReimbursementCategoryId =
  | 'meal'
  | 'studio'
  | 'support'
  | 'supplies'
  | 'marketing'
  | 'redpacket'
  | 'travel'
  | 'other'
  | 'salary'
  | 'bonus'
  | 'excluded';

export interface ReimbursementCategoryMeta {
  id: ReimbursementCategoryId;
  label: string;
  shortLabel: string;
  /** Whether included in default "报销与扶持总计" */
  isDefaultExpense: boolean;
  /** Accent hex color for pills & progress bars */
  color: string;
}

export const REIMBURSEMENT_CATEGORY_ORDER: ReimbursementCategoryId[] = [
  'meal',
  'studio',
  'supplies',
  'marketing',
  'travel',
  'other',
  'support',
  'redpacket',
  'salary',
  'bonus',
  'excluded',
];

export const DEFAULT_EXPENSE_CATEGORIES: ReimbursementCategoryId[] = [
  'meal',
  'studio',
  'supplies',
  'marketing',
  'travel',
  'other',
];

export const REIMBURSEMENT_CATEGORIES: Record<
  ReimbursementCategoryId,
  ReimbursementCategoryMeta
> = {
  meal: {
    id: 'meal',
    label: '餐费 / 聚餐报销',
    shortLabel: '餐费/聚餐',
    isDefaultExpense: true,
    color: '#047857',
  },
  studio: {
    id: 'studio',
    label: '工作室费用 / 补贴',
    shortLabel: '工作室',
    isDefaultExpense: true,
    color: '#2563eb',
  },
  support: {
    id: 'support',
    label: '个人 / 私人扶持',
    shortLabel: '个人扶持',
    isDefaultExpense: false,
    color: '#7c3aed',
  },
  supplies: {
    id: 'supplies',
    label: '水果 / 礼品 / 物资',
    shortLabel: '水果物资',
    isDefaultExpense: true,
    color: '#d97706',
  },
  marketing: {
    id: 'marketing',
    label: '团建 / 市场推广',
    shortLabel: '团建市场',
    isDefaultExpense: true,
    color: '#db2777',
  },
  redpacket: {
    id: 'redpacket',
    label: '红包 / 福利 / 补贴',
    shortLabel: '红包补贴',
    isDefaultExpense: false,
    color: '#dc2626',
  },
  travel: {
    id: 'travel',
    label: '差旅 / 交通 / 住宿',
    shortLabel: '差旅住宿',
    isDefaultExpense: true,
    color: '#0891b2',
  },
  other: {
    id: 'other',
    label: '其他报销',
    shortLabel: '其他报销',
    isDefaultExpense: true,
    color: '#64748b',
  },
  salary: {
    id: 'salary',
    label: '工资 / 讲师薪酬',
    shortLabel: '工资薪酬',
    isDefaultExpense: false,
    color: '#475569',
  },
  bonus: {
    id: 'bonus',
    label: '业务奖励（绩效/推荐/迈步）',
    shortLabel: '业务奖励',
    isDefaultExpense: false,
    color: '#b45309',
  },
  excluded: {
    id: 'excluded',
    label: '已排除（不计入）',
    shortLabel: '已排除',
    isDefaultExpense: false,
    color: '#94a3b8',
  },
};

export interface HierarchyMemberRecord {
  username: string;
  userId: string;
  parentUsername: string;
  agentLine: string;
}

export interface ReimbursementEntry {
  id: string;
  dedupeKey: string;
  batchId: string;
  txCode: string;
  userId: string;
  username: string;
  parentUsername: string;
  agentLine: string;
  rawType: string;
  rawRemark: string;
  category: ReimbursementCategoryId;
  /** Manual override preserved across future merges */
  categoryOverridden?: boolean;
  /** Positive for disbursement, negative for clawback/reversal (e.g. 餐费(彩金)) */
  amount: number;
  balanceAfter: number | null;
  isReversal: boolean;
  rowOrder: number;
}

export interface ReimbursementImportBatch {
  id: string;
  label: string;
  fileName: string;
  importedAt: string;
  totalRowsScanned: number;
  memberCountDiscovered: number;
  entriesAdded: number;
  duplicatesSkipped: number;
}

export interface ReimbursementState {
  batches: ReimbursementImportBatch[];
  members: Record<string, HierarchyMemberRecord>;
  aliases: Record<string, string>;
  entries: ReimbursementEntry[];
}

export interface ReimbursementSnapshotResponse {
  version: number;
  updatedAt: string;
  state: ReimbursementState;
}

export interface ParsedReimbursementImportPayload {
  batchLabel: string;
  fileName: string;
  totalRowsScanned: number;
  members: Record<string, HierarchyMemberRecord>;
  entries: Omit<ReimbursementEntry, 'batchId'>[];
}

export type ReimbursementImportMode = 'merge' | 'replace';

export interface ReimbursementFilterOptions {
  enabledCategories: ReimbursementCategoryId[];
  deductReversals: boolean;
  batchId: string; // 'all' or specific batchId
  searchQuery: string;
  onlyBranchesWithAmount: boolean;
}

export interface CategorySummaryItem {
  category: ReimbursementCategoryId;
  count: number;
  reversalCount: number;
  grossAmount: number;
  reversalAmount: number;
  netAmount: number;
}

export interface HierarchyTreeNode {
  username: string;
  alias: string;
  userId: string;
  parentUsername: string;
  agentLine: string;
  depth: number; // 0 = root (e.g. 代理01A线), 1 = L1 leader, ...
  isVirtualRoot: boolean;
  directChildCount: number;
  descendantCount: number;
  selfCount: number;
  selfReversalCount: number;
  selfAmount: number;
  selfMealAmount: number;
  selfMealCount: number;
  selfMealReversalCount: number;
  /** True self meal net amount regardless of whether meal pill is currently checked */
  selfMealTotalAlways: number;
  selfMealCountAlways: number;
  selfMealReversalCountAlways: number;
  teamCount: number;
  teamReversalCount: number;
  teamAmount: number;
  teamMealAmount: number;
  teamMealCount: number;
  teamMealReversalCount: number;
  /** True team meal net amount regardless of whether meal pill is currently checked */
  teamMealTotalAlways: number;
  teamMealCountAlways: number;
  teamMealReversalCountAlways: number;
  selfByCategory: Partial<Record<ReimbursementCategoryId, number>>;
  teamByCategory: Partial<Record<ReimbursementCategoryId, number>>;
  matchesSearch: boolean;
  /** True only when query directly matches this node's username, alias, or userId */
  directAccountMatch: boolean;
  children: HierarchyTreeNode[];
}

export interface MemberDetailSummary {
  node: HierarchyTreeNode;
  uplineChain: Array<{ username: string; alias: string; depth: number }>;
  selfEntries: ReimbursementEntry[];
  downlineEntries: ReimbursementEntry[];
  allTeamEntries: ReimbursementEntry[];
}

export interface ReimbursementAnalytics {
  totalAmount: number;
  totalGrossAmount: number;
  totalReversalAmount: number;
  totalCount: number;
  totalReversalCount: number;
  mealAmount: number;
  mealCount: number;
  mealSharePct: number;
  activeClaimantCount: number;
  totalMemberCount: number;
  maxDepth: number;
  topLeader: HierarchyTreeNode | null;
  /** Focused single account when searching by phone, Chinese alias, or userId */
  focusedAccount: HierarchyTreeNode | null;
  /** All person accounts directly matching the search query (sorted by exact match then meal total) */
  matchedAccounts: HierarchyTreeNode[];
  categorySummaries: Record<ReimbursementCategoryId, CategorySummaryItem>;
  roots: HierarchyTreeNode[];
  visibleRoots: HierarchyTreeNode[];
  allNodesByUsername: Record<string, HierarchyTreeNode>;
  teamRanking: HierarchyTreeNode[];
  personalRanking: HierarchyTreeNode[];
  filteredEntries: ReimbursementEntry[];
}
