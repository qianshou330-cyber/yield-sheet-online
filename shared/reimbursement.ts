import {
  REIMBURSEMENT_CATEGORY_ORDER,
  type CategorySummaryItem,
  type HierarchyMemberRecord,
  type HierarchyTreeNode,
  type MemberDetailSummary,
  type ParsedReimbursementImportPayload,
  type ReimbursementAnalytics,
  type ReimbursementCategoryId,
  type ReimbursementEntry,
  type ReimbursementFilterOptions,
  type ReimbursementImportMode,
  type ReimbursementState,
} from './reimbursementTypes.ts';

export function createEmptyReimbursementState(): ReimbursementState {
  return {
    batches: [],
    members: {},
    aliases: {},
    entries: [],
  };
}

export function normalizeReimbursementState(
  raw: Partial<ReimbursementState> | null | undefined,
): ReimbursementState {
  if (!raw || typeof raw !== 'object') {
    return createEmptyReimbursementState();
  }
  return {
    batches: Array.isArray(raw.batches) ? raw.batches : [],
    members:
      raw.members && typeof raw.members === 'object' && !Array.isArray(raw.members)
        ? raw.members
        : {},
    aliases:
      raw.aliases && typeof raw.aliases === 'object' && !Array.isArray(raw.aliases)
        ? raw.aliases
        : {},
    entries: Array.isArray(raw.entries) ? raw.entries : [],
  };
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseLooseNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  const cleaned = String(raw ?? '')
    .replace(/[\s,\t¥￥]/g, '')
    .trim();
  if (!cleaned) return NaN;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : NaN;
}

/**
 * Masks the middle 4 digits of an 11-digit mainland China phone number (e.g. 158****1588).
 * Non-phone labels such as "代理01A线" are returned unchanged.
 */
export function formatMemberAccount(username: string, maskPhone = false): string {
  const trimmed = username.trim();
  if (!maskPhone) return trimmed;
  if (/^1\d{10}$/.test(trimmed)) {
    return `${trimmed.slice(0, 3)}****${trimmed.slice(7)}`;
  }
  return trimmed;
}

export function formatMemberDisplayName(
  username: string,
  aliases: Record<string, string>,
  maskPhone = false,
): string {
  const alias = aliases[username]?.trim();
  const acct = formatMemberAccount(username, maskPhone);
  return alias ? `${alias} (${acct})` : acct;
}

export interface ClassificationResult {
  category: ReimbursementCategoryId;
  isReversal: boolean;
}

/**
 * Classifies a fund-ledger row by remark and type.
 * - Merges `聚餐报销`, `餐费`, `聚餐费用`, etc. into `'meal'`.
 * - Recognizes `subhand` clawback reversals (`餐费(彩金)`, `工资(彩金)`).
 * - Excludes system trading/capital/advance flows (`补亏损`, `补收益`, `配资`, `体验金`, `垫资`, `扶持垫资`, pure tx IDs).
 * - Keeps business bonuses (`绩效`, `推荐`, `迈步`, `上上级`, `共创`, `晋级`, `首次聚餐分享奖励`) in `'bonus'` so they never pollute meal or support reimbursements.
 */
export function classifyReimbursementRow(
  rawRemark: string,
  rawType: string,
  options?: { amount?: number; balanceAfter?: number },
): ClassificationResult | null {
  const remark = rawRemark.trim();
  const type = rawType.trim().toLowerCase();

  if (!remark) return null;

  // Handle manual clawback / reversal rows (`subhand`)
  if (type === 'subhand') {
    if (/^(餐费|聚餐报销|聚餐费用)\s*[（(]彩金[）)]$/.test(remark)) {
      return { category: 'meal', isReversal: true };
    }
    if (/^(讲师)?工资\s*[（(]彩金[）)]$/.test(remark)) {
      return { category: 'salary', isReversal: true };
    }
    if (
      /^(推荐奖励|迈步奖|迈步奖励|上上级奖励|晋级奖励|绩效奖|奖励扣回)\s*[（(]彩金[）)]$/.test(
        remark,
      )
    ) {
      return { category: 'bonus', isReversal: true };
    }
    return null;
  }

  // Only manual credit rows (`addhand`) or generic imported rows without system trading types
  if (
    type &&
    type !== 'addhand' &&
    type !== 'manual' &&
    type !== 'reimbursement' &&
    type !== '报销'
  ) {
    return null;
  }

  // Exclude pure snowflake/order-number remarks and system capital/trading flows first
  if (/^\d{15,}$/.test(remark)) return null;
  if (
    /补亏损|补收益|体验金|体验盈利|补体验|^体验$|配资|垫资|^充值$|余额恢复|余额转移|^结算$/.test(
      remark,
    )
  ) {
    return null;
  }

  // Exclude opening account capital seeded under bare remark "扶持" (e.g. ¥12,000 from ¥0 balance)
  if (
    remark === '扶持' &&
    options?.amount !== undefined &&
    options.amount >= 10000 &&
    options.balanceAfter !== undefined &&
    Number.isFinite(options.balanceAfter) &&
    Math.abs(options.balanceAfter - options.amount) < 1
  ) {
    return null;
  }

  // Business bonuses (must run BEFORE meal/support so "首次聚餐分享奖励", "扶持奖励", "个人达成奖" don't misclassify!)
  if (
    /绩效|推荐|上上级|上上加|^上上$|迈步|晋级|晋升|共创奖|达成奖|扶持奖励|分享.*奖励|发布奖励|提现.*奖励|推广奖励|^奖励$/.test(
      remark,
    )
  ) {
    return { category: 'bonus', isReversal: false };
  }

  // 1. Meal & Group Dining Reimbursements (merged as requested!)
  if (/餐费|聚餐|饭费|餐饮|伙食/.test(remark)) {
    return { category: 'meal', isReversal: false };
  }

  // 2. Travel / Transport / Lodging
  if (/路费|车费|火车票|机票|高铁|打车|高速|油费|差旅|酒店|住宿|交通/.test(remark)) {
    return { category: 'travel', isReversal: false };
  }

  // 3. Fruits / Gifts / Supplies
  if (
    /水果|果园|小米|大米|茶叶|鲜花|礼品|立冬饺子|奶茶|炸鸡腿|饮料|瓜子|零食/.test(remark)
  ) {
    return { category: 'supplies', isReversal: false };
  }

  // 4. Studio Expenses / Subsidies / Equipment
  if (/工作室|营业执照|一体机|办公/.test(remark)) {
    return { category: 'studio', isReversal: false };
  }

  // 5. Team Building & Market Promotion Expenses
  if (
    /团建费用|市场费用|市场报销|外省市场|广告牌|音乐编曲|马甲|衣服|手机费用|微信号|话费|报销费用/.test(
      remark,
    )
  ) {
    return { category: 'marketing', isReversal: false };
  }

  // 6. Red Packets / Welfare / Withdrawal Fee Subsidies
  if (/红包|提现补贴|手续费|双十一补贴|福利/.test(remark)) {
    return { category: 'redpacket', isReversal: false };
  }

  // 7. Personal / Private Support Grants
  if (/扶持/.test(remark)) {
    return { category: 'support', isReversal: false };
  }

  // 8. Salary / Lecturer Compensation
  if (/工资|薪资|薪酬/.test(remark)) {
    return { category: 'salary', isReversal: false };
  }

  // Fallback: catch any future explicit reimbursement/expense wording
  if (/报销|费用|补贴|津贴|开支/.test(remark)) {
    return { category: 'other', isReversal: false };
  }

  return null;
}

const COLUMN_ALIASES = {
  remark: ['备注', '事由', '报销类型', '说明', '摘要', 'remark'],
  txCode: ['提现码', '流水号', '单号', '订单号', '编号', 'txcode', 'orderno'],
  userId: ['用户id', 'uid', '成员id', 'userid'],
  username: ['用户名', '账号', '手机号', '成员', '报销人', '姓名', 'username'],
  type: ['类型', '变动类型', '操作类型', 'type'],
  amount: ['提现金额', '变动金额', '报销金额', '发生额', '变化金额', 'delta'],
  balance: ['金额', '余额', '账户余额', '变动后余额', 'balance'],
  parent: ['所属上级', '上级', '直属上级', '推荐人', '上级账号', 'parent'],
  agentLine: ['代理线', '所属代理线', '团队线', '线路', '线别', 'line'],
} as const;

function normalizeHeaderName(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

function findColumnIndex(
  headers: string[],
  aliases: readonly string[],
  excludeIndex = -1,
): number {
  // Exact match first
  for (const alias of aliases) {
    const idx = headers.findIndex((h, i) => i !== excludeIndex && h === alias);
    if (idx !== -1) return idx;
  }
  // Substring match fallback
  for (const alias of aliases) {
    const idx = headers.findIndex(
      (h, i) => i !== excludeIndex && h.length > 0 && h.includes(alias),
    );
    if (idx !== -1) return idx;
  }
  return -1;
}

export interface RawTableParseResult {
  payload: ParsedReimbursementImportPayload;
  detectedColumns: {
    remark: string;
    txCode: string;
    username: string;
    amount: string;
    parent: string;
    agentLine: string;
    type: string;
  };
  skippedSystemRows: number;
}

/**
 * Two-pass parser for raw 2D sheet rows (row 0 = headers, rows 1..N = data).
 * Pass 1 indexes the complete member -> parent -> agentLine directory across ALL rows
 * (including non-reimbursement trading rows) so multi-level trees never break at 0-expense uplines.
 * Pass 2 extracts reimbursement/reversal/salary/bonus entries with deterministic dedupe keys.
 */
export function parseReimbursementMatrix(
  matrix: unknown[][],
  fileName: string,
  batchLabel?: string,
): RawTableParseResult {
  if (!Array.isArray(matrix) || matrix.length < 2) {
    throw new Error('表格内容为空或缺少数据行，请检查上传的文件');
  }

  // Locate header row (first non-empty row within first 5 rows)
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(5, matrix.length); i += 1) {
    const row = matrix[i];
    if (Array.isArray(row) && row.some((c) => String(c ?? '').trim() !== '')) {
      const norm = row.map(normalizeHeaderName);
      if (
        findColumnIndex(norm, COLUMN_ALIASES.username) !== -1 ||
        findColumnIndex(norm, COLUMN_ALIASES.remark) !== -1
      ) {
        headerRowIdx = i;
        break;
      }
    }
  }

  const rawHeaders = (matrix[headerRowIdx] || []).map((c) => String(c ?? '').trim());
  const normHeaders = rawHeaders.map(normalizeHeaderName);

  const colRemark = findColumnIndex(normHeaders, COLUMN_ALIASES.remark);
  const colTx = findColumnIndex(normHeaders, COLUMN_ALIASES.txCode);
  const colUid = findColumnIndex(normHeaders, COLUMN_ALIASES.userId);
  const colUser = findColumnIndex(normHeaders, COLUMN_ALIASES.username);
  const colType = findColumnIndex(normHeaders, COLUMN_ALIASES.type);
  let colAmount = findColumnIndex(normHeaders, COLUMN_ALIASES.amount);
  const colBalance = findColumnIndex(normHeaders, COLUMN_ALIASES.balance, colAmount);
  // If sheet has ONLY an "金额" column (no separate "提现金额"), treat "金额" as amount
  if (colAmount === -1 && colBalance !== -1) {
    colAmount = colBalance;
  }
  const colParent = findColumnIndex(normHeaders, COLUMN_ALIASES.parent);
  const colLine = findColumnIndex(normHeaders, COLUMN_ALIASES.agentLine);

  if (colUser === -1 || colAmount === -1 || colRemark === -1) {
    throw new Error(
      '未能在表头中识别出必要列（需要包含「备注」「用户名」「提现金额/报销金额」），请确认上传的是资金明细或报销表格',
    );
  }

  const members: Record<string, HierarchyMemberRecord> = {};
  const entries: Omit<ReimbursementEntry, 'batchId'>[] = [];
  const localDedupe = new Set<string>();
  const unnamedReversalCandidates: Array<{
    rowOrder: number;
    txCode: string;
    userId: string;
    username: string;
    parentUsername: string;
    agentLine: string;
    rawType: string;
    rawRemark: string;
    absAmount: number;
    balanceAfter: number | null;
  }> = [];
  let totalRowsScanned = 0;
  let skippedSystemRows = 0;

  for (let r = headerRowIdx + 1; r < matrix.length; r += 1) {
    const row = matrix[r];
    if (!Array.isArray(row) || row.every((c) => String(c ?? '').trim() === '')) {
      continue;
    }
    totalRowsScanned += 1;

    const username = String(row[colUser] ?? '').trim();
    const userId = colUid !== -1 ? String(row[colUid] ?? '').trim() : '';
    const parentUsername = colParent !== -1 ? String(row[colParent] ?? '').trim() : '';
    const agentLine = colLine !== -1 ? String(row[colLine] ?? '').trim() : '';
    const rawRemark = String(row[colRemark] ?? '').trim();
    const rawType = colType !== -1 ? String(row[colType] ?? '').trim() : 'addhand';
    const txCode = colTx !== -1 ? String(row[colTx] ?? '').trim() : '';
    const amount = parseLooseNumber(row[colAmount]);
    const balanceAfter =
      colBalance !== -1 && colBalance !== colAmount
        ? parseLooseNumber(row[colBalance])
        : NaN;

    // Pass 1: always record hierarchy relationship even for non-reimbursement trading rows
    if (username) {
      const existing = members[username];
      const safeParent = parentUsername && parentUsername !== username ? parentUsername : '';
      members[username] = {
        username,
        userId: userId || existing?.userId || '',
        parentUsername: safeParent || existing?.parentUsername || '',
        agentLine: agentLine || existing?.agentLine || '',
      };
    }

    // Pass 2: classify and extract reimbursement/reversal/salary/bonus records
    const classified = classifyReimbursementRow(rawRemark, rawType, {
      amount,
      balanceAfter,
    });
    if (!classified || !username || !Number.isFinite(amount) || amount === 0) {
      // Stage unnamed / numeric-order-ID `subhand` clawbacks for Pass 2b pairing
      if (
        username &&
        rawType.trim().toLowerCase() === 'subhand' &&
        Number.isFinite(amount) &&
        amount < 0 &&
        (/^[（(]彩金[）)]$/.test(rawRemark) || /^\d{15,}\s*[（(]彩金[）)]$/.test(rawRemark))
      ) {
        unnamedReversalCandidates.push({
          rowOrder: r,
          txCode,
          userId,
          username,
          parentUsername: parentUsername && parentUsername !== username ? parentUsername : '',
          agentLine,
          rawType,
          rawRemark,
          absAmount: Math.abs(roundMoney(amount)),
          balanceAfter: Number.isFinite(balanceAfter) ? roundMoney(balanceAfter) : null,
        });
      }
      skippedSystemRows += 1;
      continue;
    }

    const signedAmount = classified.isReversal
      ? -Math.abs(roundMoney(amount))
      : roundMoney(amount);

    const dedupeKey = txCode
      ? `${txCode}|${username}|${signedAmount.toFixed(2)}|${rawRemark}`
      : `row|${r}|${username}|${signedAmount.toFixed(2)}|${rawRemark}`;

    if (localDedupe.has(dedupeKey)) {
      continue;
    }
    localDedupe.add(dedupeKey);

    entries.push({
      id: `reimb-${txCode || r}-${entries.length}`,
      dedupeKey,
      txCode,
      userId,
      username,
      parentUsername: parentUsername && parentUsername !== username ? parentUsername : '',
      agentLine,
      rawType,
      rawRemark,
      category: classified.category,
      amount: signedAmount,
      balanceAfter: Number.isFinite(balanceAfter) ? roundMoney(balanceAfter) : null,
      isReversal: classified.isReversal,
      rowOrder: r,
    });
  }

  // Pass 2b: Pair unnamed / numeric-txCode `subhand` clawbacks (e.g. "2125599841114525696(彩金)" or "(彩金)")
  // against same-user preceding positive reimbursement/bonus entries verified by balance continuity or tight snowflake time gap.
  if (unnamedReversalCandidates.length > 0 && entries.length > 0) {
    const positiveByUser = new Map<string, Omit<ReimbursementEntry, 'batchId'>[]>();
    for (const entry of entries) {
      if (entry.isReversal || entry.amount <= 0) continue;
      let list = positiveByUser.get(entry.username);
      if (!list) {
        list = [];
        positiveByUser.set(entry.username, list);
      }
      list.push(entry);
    }

    const pairedPositiveIds = new Set<string>();
    const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

    for (const cand of unnamedReversalCandidates) {
      const pool = positiveByUser.get(cand.username);
      if (!pool || pool.length === 0) continue;

      const candTxBig = /^\d{15,}$/.test(cand.txCode) ? BigInt(cand.txCode) : null;
      let bestMatch: Omit<ReimbursementEntry, 'batchId'> | null = null;
      let bestPriority = 99;
      let bestGap = Number.POSITIVE_INFINITY;

      for (const pos of pool) {
        if (pairedPositiveIds.has(pos.id)) continue;
        if (Math.abs(pos.amount - cand.absAmount) >= 0.01) continue;

        const posTxBig = /^\d{15,}$/.test(pos.txCode) ? BigInt(pos.txCode) : null;
        let isPreceding = false;
        let gapMs = Number.POSITIVE_INFINITY;
        if (candTxBig !== null && posTxBig !== null) {
          if (candTxBig <= posTxBig) continue;
          isPreceding = true;
          gapMs = Number((candTxBig - posTxBig) >> 22n);
        } else {
          // Reverse-chronological exports put newer rows at smaller rowOrder
          if (pos.rowOrder <= cand.rowOrder) continue;
          isPreceding = true;
          gapMs = (pos.rowOrder - cand.rowOrder) * 1000;
        }
        if (!isPreceding) continue;

        const balanceMatches =
          pos.balanceAfter !== null &&
          cand.balanceAfter !== null &&
          Math.abs(pos.balanceAfter - cand.absAmount - cand.balanceAfter) < 1.0;
        const withinShortWindow = candTxBig !== null && posTxBig !== null && gapMs <= TWO_HOURS_MS;

        if (!balanceMatches && !withinShortWindow) continue;

        const priority = balanceMatches ? 1 : 2;
        if (priority < bestPriority || (priority === bestPriority && gapMs < bestGap)) {
          bestPriority = priority;
          bestGap = gapMs;
          bestMatch = pos;
        }
      }

      if (!bestMatch) continue;
      pairedPositiveIds.add(bestMatch.id);

      const signedAmount = -cand.absAmount;
      const dedupeKey = cand.txCode
        ? `${cand.txCode}|${cand.username}|${signedAmount.toFixed(2)}|${cand.rawRemark}`
        : `row|${cand.rowOrder}|${cand.username}|${signedAmount.toFixed(2)}|${cand.rawRemark}`;
      if (localDedupe.has(dedupeKey)) continue;
      localDedupe.add(dedupeKey);

      entries.push({
        id: `reimb-${cand.txCode || cand.rowOrder}-${entries.length}`,
        dedupeKey,
        txCode: cand.txCode,
        userId: cand.userId,
        username: cand.username,
        parentUsername: cand.parentUsername,
        agentLine: cand.agentLine,
        rawType: cand.rawType,
        rawRemark: `${cand.rawRemark} [冲销:${bestMatch.rawRemark}]`,
        category: bestMatch.category,
        amount: signedAmount,
        balanceAfter: cand.balanceAfter,
        isReversal: true,
        rowOrder: cand.rowOrder,
      });
      skippedSystemRows = Math.max(0, skippedSystemRows - 1);
    }
  }

  const defaultLabel =
    batchLabel?.trim() ||
    fileName.replace(/\.(xlsx|xls|csv)$/i, '').trim() ||
    `导入批次 ${new Date().toLocaleDateString('zh-CN')}`;

  return {
    payload: {
      batchLabel: defaultLabel,
      fileName,
      totalRowsScanned,
      members,
      entries,
    },
    detectedColumns: {
      remark: rawHeaders[colRemark] || '',
      txCode: colTx !== -1 ? rawHeaders[colTx] || '' : '（未检测到）',
      username: rawHeaders[colUser] || '',
      amount: rawHeaders[colAmount] || '',
      parent: colParent !== -1 ? rawHeaders[colParent] || '' : '（未检测到）',
      agentLine: colLine !== -1 ? rawHeaders[colLine] || '' : '（未检测到）',
      type: colType !== -1 ? rawHeaders[colType] || '' : '（默认手工入账）',
    },
    skippedSystemRows,
  };
}

export function mergeReimbursementImport(
  current: ReimbursementState,
  payload: ParsedReimbursementImportPayload,
  mode: ReimbursementImportMode,
  nowIso = new Date().toISOString(),
): {
  nextState: ReimbursementState;
  entriesAdded: number;
  duplicatesSkipped: number;
  batchId: string;
} {
  const batchId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const baseState: ReimbursementState =
    mode === 'replace'
      ? {
          batches: [],
          members: {},
          aliases: { ...current.aliases }, // preserve user-defined Chinese aliases even on replace!
          entries: [],
        }
      : {
          batches: [...current.batches],
          members: { ...current.members },
          aliases: { ...current.aliases },
          entries: [...current.entries],
        };

  // Merge member directory (newer import enriches missing parent/userId/agentLine without losing prior links)
  for (const [uname, rec] of Object.entries(payload.members || {})) {
    if (!uname) continue;
    const prev = baseState.members[uname];
    baseState.members[uname] = {
      username: uname,
      userId: rec.userId || prev?.userId || '',
      parentUsername:
        rec.parentUsername && rec.parentUsername !== uname
          ? rec.parentUsername
          : prev?.parentUsername || '',
      agentLine: rec.agentLine || prev?.agentLine || '',
    };
  }

  const existingKeys = new Set(baseState.entries.map((e) => e.dedupeKey));
  let entriesAdded = 0;
  let duplicatesSkipped = 0;

  for (const item of payload.entries || []) {
    if (!item.dedupeKey || existingKeys.has(item.dedupeKey)) {
      duplicatesSkipped += 1;
      continue;
    }
    existingKeys.add(item.dedupeKey);
    baseState.entries.push({
      ...item,
      id: `${batchId}-${entriesAdded + 1}`,
      batchId,
    });
    entriesAdded += 1;
  }

  baseState.batches.unshift({
    id: batchId,
    label: payload.batchLabel || payload.fileName || batchId,
    fileName: payload.fileName || 'unknown.xlsx',
    importedAt: nowIso,
    totalRowsScanned: payload.totalRowsScanned,
    memberCountDiscovered: Object.keys(payload.members || {}).length,
    entriesAdded,
    duplicatesSkipped,
  });

  return {
    nextState: baseState,
    entriesAdded,
    duplicatesSkipped,
    batchId,
  };
}

export function deleteReimbursementBatch(
  current: ReimbursementState,
  batchId: string,
): ReimbursementState {
  return {
    batches: current.batches.filter((b) => b.id !== batchId),
    members: { ...current.members },
    aliases: { ...current.aliases },
    entries: current.entries.filter((e) => e.batchId !== batchId),
  };
}

export function updateMemberAlias(
  current: ReimbursementState,
  username: string,
  alias: string,
): ReimbursementState {
  const nextAliases = { ...current.aliases };
  const cleaned = alias.trim();
  if (cleaned) {
    nextAliases[username] = cleaned;
  } else {
    delete nextAliases[username];
  }
  return {
    ...current,
    aliases: nextAliases,
  };
}

export function updateEntryCategory(
  current: ReimbursementState,
  entryId: string,
  category: ReimbursementCategoryId,
): ReimbursementState {
  let found = false;
  const nextEntries = current.entries.map((entry) => {
    if (entry.id !== entryId) return entry;
    found = true;
    return {
      ...entry,
      category,
      categoryOverridden: true,
    };
  });
  if (!found) {
    throw new Error('未找到对应的报销记录');
  }
  return {
    ...current,
    entries: nextEntries,
  };
}

function compareEntriesChronoDesc(a: ReimbursementEntry, b: ReimbursementEntry): number {
  const aIsBig = /^\d{10,}$/.test(a.txCode);
  const bIsBig = /^\d{10,}$/.test(b.txCode);
  if (aIsBig && bIsBig) {
    const ba = BigInt(a.txCode);
    const bb = BigInt(b.txCode);
    if (ba !== bb) return bb > ba ? 1 : -1;
  }
  if (a.amount !== b.amount) return Math.abs(b.amount) - Math.abs(a.amount);
  return a.rowOrder - b.rowOrder;
}

export function buildReimbursementAnalytics(
  state: ReimbursementState,
  filters: ReimbursementFilterOptions,
): ReimbursementAnalytics {
  const enabledSet = new Set<ReimbursementCategoryId>(filters.enabledCategories);
  const query = filters.searchQuery.trim().toLowerCase();

  // Initialize category summary table across ALL categories (scoped by batchId & deductReversals)
  const categorySummaries = {} as Record<ReimbursementCategoryId, CategorySummaryItem>;
  for (const catId of REIMBURSEMENT_CATEGORY_ORDER) {
    categorySummaries[catId] = {
      category: catId,
      count: 0,
      reversalCount: 0,
      grossAmount: 0,
      reversalAmount: 0,
      netAmount: 0,
    };
  }

  const batchEntries =
    filters.batchId && filters.batchId !== 'all'
      ? state.entries.filter((e) => e.batchId === filters.batchId)
      : state.entries;

  for (const entry of batchEntries) {
    const bucket = categorySummaries[entry.category];
    if (!bucket) continue;
    if (entry.isReversal) {
      bucket.reversalCount += 1;
      bucket.reversalAmount = roundMoney(bucket.reversalAmount + entry.amount);
    } else {
      bucket.count += 1;
      bucket.grossAmount = roundMoney(bucket.grossAmount + entry.amount);
    }
    bucket.netAmount = roundMoney(
      filters.deductReversals
        ? bucket.grossAmount + bucket.reversalAmount
        : bucket.grossAmount,
    );
  }

  // Always-on meal aggregation (respects batch & deductReversals even if user temporarily unchecks meal pill)
  const alwaysSelfMealMap = new Map<string, number>();
  const alwaysSelfMealCountMap = new Map<string, number>();
  const alwaysSelfMealRevCountMap = new Map<string, number>();
  for (const entry of batchEntries) {
    if (entry.category !== 'meal') continue;
    if (entry.isReversal && !filters.deductReversals) continue;
    alwaysSelfMealMap.set(
      entry.username,
      roundMoney((alwaysSelfMealMap.get(entry.username) || 0) + entry.amount),
    );
    if (entry.isReversal) {
      alwaysSelfMealRevCountMap.set(
        entry.username,
        (alwaysSelfMealRevCountMap.get(entry.username) || 0) + 1,
      );
    } else {
      alwaysSelfMealCountMap.set(
        entry.username,
        (alwaysSelfMealCountMap.get(entry.username) || 0) + 1,
      );
    }
  }

  // Filter active entries according to enabled categories & reversal toggle
  const activeEntries = batchEntries.filter((entry) => {
    if (!enabledSet.has(entry.category)) return false;
    if (entry.isReversal && !filters.deductReversals) return false;
    return true;
  });

  // Aggregate per-user direct stats
  const selfAmountMap = new Map<string, number>();
  const selfMealMap = new Map<string, number>();
  const selfMealCountMap = new Map<string, number>();
  const selfMealRevCountMap = new Map<string, number>();
  const selfCountMap = new Map<string, number>();
  const selfRevCountMap = new Map<string, number>();
  const selfByCatMap = new Map<string, Partial<Record<ReimbursementCategoryId, number>>>();
  const matchedUsersByEntry = new Set<string>();

  let totalAmount = 0;
  let totalGrossAmount = 0;
  let totalReversalAmount = 0;
  let totalCount = 0;
  let totalReversalCount = 0;
  let mealAmount = 0;
  let mealCount = 0;

  for (const entry of activeEntries) {
    totalAmount = roundMoney(totalAmount + entry.amount);
    if (entry.isReversal) {
      totalReversalCount += 1;
      totalReversalAmount = roundMoney(totalReversalAmount + entry.amount);
      selfRevCountMap.set(entry.username, (selfRevCountMap.get(entry.username) || 0) + 1);
    } else {
      totalCount += 1;
      totalGrossAmount = roundMoney(totalGrossAmount + entry.amount);
      selfCountMap.set(entry.username, (selfCountMap.get(entry.username) || 0) + 1);
    }

    selfAmountMap.set(
      entry.username,
      roundMoney((selfAmountMap.get(entry.username) || 0) + entry.amount),
    );

    if (entry.category === 'meal') {
      mealAmount = roundMoney(mealAmount + entry.amount);
      if (entry.isReversal) {
        selfMealRevCountMap.set(
          entry.username,
          (selfMealRevCountMap.get(entry.username) || 0) + 1,
        );
      } else {
        mealCount += 1;
        selfMealCountMap.set(
          entry.username,
          (selfMealCountMap.get(entry.username) || 0) + 1,
        );
      }
      selfMealMap.set(
        entry.username,
        roundMoney((selfMealMap.get(entry.username) || 0) + entry.amount),
      );
    }

    let catMap = selfByCatMap.get(entry.username);
    if (!catMap) {
      catMap = {};
      selfByCatMap.set(entry.username, catMap);
    }
    catMap[entry.category] = roundMoney((catMap[entry.category] || 0) + entry.amount);

    if (query) {
      const alias = (state.aliases[entry.username] || '').toLowerCase();
      if (
        entry.username.toLowerCase().includes(query) ||
        alias.includes(query) ||
        entry.rawRemark.toLowerCase().includes(query) ||
        entry.parentUsername.toLowerCase().includes(query) ||
        entry.agentLine.toLowerCase().includes(query) ||
        entry.txCode.toLowerCase().includes(query)
      ) {
        matchedUsersByEntry.add(entry.username);
      }
    }
  }

  // Build unified node set from member directory + any entry users/parents
  const memberInfo = new Map<string, HierarchyMemberRecord>();
  for (const [uname, rec] of Object.entries(state.members)) {
    memberInfo.set(uname, rec);
  }
  for (const entry of batchEntries) {
    if (!memberInfo.has(entry.username)) {
      memberInfo.set(entry.username, {
        username: entry.username,
        userId: entry.userId,
        parentUsername: entry.parentUsername,
        agentLine: entry.agentLine,
      });
    }
  }

  // Ensure every referenced parent also exists as a node (e.g. virtual roots like "代理01A线" or orphan roots)
  const virtualRoots = new Set<string>();
  const childrenOf = new Map<string, string[]>();
  const allUsernames = new Set<string>(memberInfo.keys());

  for (const rec of memberInfo.values()) {
    const p = rec.parentUsername;
    if (p && p !== rec.username) {
      if (!allUsernames.has(p)) {
        allUsernames.add(p);
        virtualRoots.add(p);
        memberInfo.set(p, {
          username: p,
          userId: '',
          parentUsername: '',
          agentLine: rec.agentLine,
        });
      }
      let list = childrenOf.get(p);
      if (!list) {
        list = [];
        childrenOf.set(p, list);
      }
      list.push(rec.username);
    }
  }

  // Find root nodes (no parent, or parent creates a cycle)
  const rootUsernames: string[] = [];
  for (const uname of allUsernames) {
    const rec = memberInfo.get(uname);
    if (!rec?.parentUsername || !allUsernames.has(rec.parentUsername)) {
      rootUsernames.push(uname);
    }
  }

  const allNodesByUsername: Record<string, HierarchyTreeNode> = {};
  let maxDepth = 0;

  function buildNode(
    username: string,
    depth: number,
    ancestors: Set<string>,
  ): HierarchyTreeNode {
    if (depth + 1 > maxDepth) maxDepth = depth + 1;
    const rec = memberInfo.get(username) || {
      username,
      userId: '',
      parentUsername: '',
      agentLine: '',
    };
    const alias = state.aliases[username] || '';

    const rawChildren = childrenOf.get(username) || [];
    const childNodes: HierarchyTreeNode[] = [];
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(username);

    for (const ch of rawChildren) {
      if (nextAncestors.has(ch)) continue; // cycle guard
      childNodes.push(buildNode(ch, depth + 1, nextAncestors));
    }

    childNodes.sort((a, b) => {
      if (b.teamAmount !== a.teamAmount) return b.teamAmount - a.teamAmount;
      if (b.teamMealTotalAlways !== a.teamMealTotalAlways) {
        return b.teamMealTotalAlways - a.teamMealTotalAlways;
      }
      if (b.descendantCount !== a.descendantCount) {
        return b.descendantCount - a.descendantCount;
      }
      return a.username.localeCompare(b.username);
    });

    const selfAmount = selfAmountMap.get(username) || 0;
    const selfMealAmount = selfMealMap.get(username) || 0;
    const selfMealCount = selfMealCountMap.get(username) || 0;
    const selfMealReversalCount = selfMealRevCountMap.get(username) || 0;
    const selfMealTotalAlways = alwaysSelfMealMap.get(username) || 0;
    const selfMealCountAlways = alwaysSelfMealCountMap.get(username) || 0;
    const selfMealReversalCountAlways = alwaysSelfMealRevCountMap.get(username) || 0;
    const selfCount = selfCountMap.get(username) || 0;
    const selfReversalCount = selfRevCountMap.get(username) || 0;
    const selfByCategory = { ...(selfByCatMap.get(username) || {}) };

    let teamAmount = selfAmount;
    let teamMealAmount = selfMealAmount;
    let teamMealCount = selfMealCount;
    let teamMealReversalCount = selfMealReversalCount;
    let teamMealTotalAlways = selfMealTotalAlways;
    let teamMealCountAlways = selfMealCountAlways;
    let teamMealReversalCountAlways = selfMealReversalCountAlways;
    let teamCount = selfCount;
    let teamReversalCount = selfReversalCount;
    let descendantCount = 0;
    const teamByCategory: Partial<Record<ReimbursementCategoryId, number>> = {
      ...selfByCategory,
    };

    for (const ch of childNodes) {
      teamAmount = roundMoney(teamAmount + ch.teamAmount);
      teamMealAmount = roundMoney(teamMealAmount + ch.teamMealAmount);
      teamMealCount += ch.teamMealCount;
      teamMealReversalCount += ch.teamMealReversalCount;
      teamMealTotalAlways = roundMoney(teamMealTotalAlways + ch.teamMealTotalAlways);
      teamMealCountAlways += ch.teamMealCountAlways;
      teamMealReversalCountAlways += ch.teamMealReversalCountAlways;
      teamCount += ch.teamCount;
      teamReversalCount += ch.teamReversalCount;
      descendantCount += 1 + ch.descendantCount;
      for (const [catKey, amt] of Object.entries(ch.teamByCategory)) {
        const ck = catKey as ReimbursementCategoryId;
        teamByCategory[ck] = roundMoney((teamByCategory[ck] || 0) + (amt || 0));
      }
    }

    const directAccountMatch =
      !!query &&
      (username.toLowerCase().includes(query) ||
        alias.toLowerCase().includes(query) ||
        (!!rec.userId && rec.userId.toLowerCase().includes(query)));

    const directMatch =
      !query ||
      directAccountMatch ||
      rec.agentLine.toLowerCase().includes(query) ||
      matchedUsersByEntry.has(username);

    const node: HierarchyTreeNode = {
      username,
      alias,
      userId: rec.userId,
      parentUsername: rec.parentUsername,
      agentLine: rec.agentLine,
      depth,
      isVirtualRoot: virtualRoots.has(username),
      directChildCount: childNodes.length,
      descendantCount,
      selfCount,
      selfReversalCount,
      selfAmount,
      selfMealAmount,
      selfMealCount,
      selfMealReversalCount,
      selfMealTotalAlways,
      selfMealCountAlways,
      selfMealReversalCountAlways,
      teamCount,
      teamReversalCount,
      teamAmount,
      teamMealAmount,
      teamMealCount,
      teamMealReversalCount,
      teamMealTotalAlways,
      teamMealCountAlways,
      teamMealReversalCountAlways,
      selfByCategory,
      teamByCategory,
      matchesSearch: directMatch,
      directAccountMatch,
      children: childNodes,
    };

    allNodesByUsername[username] = node;
    return node;
  }

  const roots = rootUsernames
    .map((u) => buildNode(u, 0, new Set()))
    .sort((a, b) => {
      if (b.teamAmount !== a.teamAmount) return b.teamAmount - a.teamAmount;
      return b.descendantCount - a.descendantCount;
    });

  // Filter tree for display (preserving uplines AND full downline subtrees under directly searched accounts!)
  function pruneTree(
    node: HierarchyTreeNode,
    ancestorDirectAccountMatched = false,
  ): HierarchyTreeNode | null {
    const nextAncestorMatched = ancestorDirectAccountMatched || node.directAccountMatch;
    const keptChildren = node.children
      .map((child) => pruneTree(child, nextAncestorMatched))
      .filter((c): c is HierarchyTreeNode => c !== null);

    const hasAmount =
      node.selfCount > 0 ||
      node.selfReversalCount > 0 ||
      node.teamCount > 0 ||
      node.teamReversalCount > 0 ||
      node.teamAmount !== 0;

    if (filters.onlyBranchesWithAmount && !hasAmount && !node.directAccountMatch) {
      return null;
    }

    if (query) {
      const keep =
        ancestorDirectAccountMatched || node.matchesSearch || keptChildren.length > 0;
      if (!keep) return null;
    }

    return {
      ...node,
      children: keptChildren,
    };
  }

  const visibleRoots = roots
    .map((r) => pruneTree(r, false))
    .filter((r): r is HierarchyTreeNode => r !== null);

  // Leaderboards (exclude non-person virtual agency roots like "代理01A线" from personal/leader rankings)
  const personNodes = Object.values(allNodesByUsername).filter(
    (n) => !/^代理/.test(n.username),
  );

  const teamRanking = personNodes
    .filter((n) => n.teamCount > 0 || n.teamAmount !== 0)
    .sort((a, b) => b.teamAmount - a.teamAmount || b.teamCount - a.teamCount);

  const personalRanking = personNodes
    .filter((n) => n.selfCount > 0 || n.selfAmount !== 0)
    .sort((a, b) => b.selfAmount - a.selfAmount || b.selfCount - a.selfCount);

  // Top L1 team leader highlight
  const l1Candidates = personNodes.filter(
    (n) => n.depth === 1 && (n.teamCount > 0 || n.teamAmount !== 0),
  );
  const topLeader =
    (l1Candidates.length > 0 ? l1Candidates : teamRanking).sort(
      (a, b) => b.teamAmount - a.teamAmount,
    )[0] || null;

  // Single-account focused lookup (when searching phone / Chinese alias / userId)
  const isExactAccountMatch = (n: HierarchyTreeNode): boolean => {
    if (!query) return false;
    return (
      n.username.toLowerCase() === query ||
      (!!n.alias && n.alias.toLowerCase() === query) ||
      (!!n.userId && n.userId.toLowerCase() === query)
    );
  };

  const matchedAccounts = query
    ? personNodes
        .filter((n) => n.directAccountMatch)
        .sort((a, b) => {
          const ea = isExactAccountMatch(a) ? 1 : 0;
          const eb = isExactAccountMatch(b) ? 1 : 0;
          if (eb !== ea) return eb - ea;
          if (b.teamMealTotalAlways !== a.teamMealTotalAlways) {
            return b.teamMealTotalAlways - a.teamMealTotalAlways;
          }
          if (b.selfMealTotalAlways !== a.selfMealTotalAlways) {
            return b.selfMealTotalAlways - a.selfMealTotalAlways;
          }
          return b.teamAmount - a.teamAmount;
        })
    : [];

  const focusedAccount =
    matchedAccounts.length > 0 &&
    (isExactAccountMatch(matchedAccounts[0]) || matchedAccounts.length <= 8)
      ? matchedAccounts[0]
      : null;

  // Filtered itemized entries (search-scoped & reverse-chronological)
  const filteredEntries = activeEntries
    .filter((entry) => {
      if (!query) return true;
      const alias = (state.aliases[entry.username] || '').toLowerCase();
      const parentAlias = (state.aliases[entry.parentUsername] || '').toLowerCase();
      return (
        entry.username.toLowerCase().includes(query) ||
        alias.includes(query) ||
        entry.parentUsername.toLowerCase().includes(query) ||
        parentAlias.includes(query) ||
        entry.rawRemark.toLowerCase().includes(query) ||
        entry.txCode.toLowerCase().includes(query) ||
        entry.agentLine.toLowerCase().includes(query)
      );
    })
    .sort(compareEntriesChronoDesc);

  const activeClaimantCount = personalRanking.length;
  const totalMemberCount = personNodes.length;
  const mealSharePct =
    totalAmount > 0 ? Math.round((mealAmount / totalAmount) * 1000) / 10 : 0;

  return {
    totalAmount,
    totalGrossAmount,
    totalReversalAmount,
    totalCount,
    totalReversalCount,
    mealAmount,
    mealCount,
    mealSharePct,
    activeClaimantCount,
    totalMemberCount,
    maxDepth,
    topLeader,
    focusedAccount,
    matchedAccounts,
    categorySummaries,
    roots,
    visibleRoots,
    allNodesByUsername,
    teamRanking,
    personalRanking,
    filteredEntries,
  };
}

export function buildMemberDetailSummary(
  state: ReimbursementState,
  analytics: ReimbursementAnalytics,
  username: string,
  filters: ReimbursementFilterOptions,
): MemberDetailSummary | null {
  const node = analytics.allNodesByUsername[username];
  if (!node) return null;

  // Trace upline breadcrumb chain (root -> ... -> node)
  const uplineChain: Array<{ username: string; alias: string; depth: number }> = [];
  const seen = new Set<string>();
  let cur: HierarchyTreeNode | undefined = node;
  while (cur && !seen.has(cur.username)) {
    seen.add(cur.username);
    uplineChain.unshift({
      username: cur.username,
      alias: cur.alias,
      depth: cur.depth,
    });
    cur = cur.parentUsername ? analytics.allNodesByUsername[cur.parentUsername] : undefined;
  }

  // Collect all descendant usernames
  const descendantSet = new Set<string>();
  function collect(n: HierarchyTreeNode) {
    for (const ch of n.children) {
      descendantSet.add(ch.username);
      collect(ch);
    }
  }
  collect(node);

  const enabledSet = new Set<ReimbursementCategoryId>(filters.enabledCategories);
  const scoped = state.entries.filter((e) => {
    if (filters.batchId && filters.batchId !== 'all' && e.batchId !== filters.batchId) {
      return false;
    }
    if (!enabledSet.has(e.category)) return false;
    if (e.isReversal && !filters.deductReversals) return false;
    return e.username === username || descendantSet.has(e.username);
  });

  scoped.sort(compareEntriesChronoDesc);
  const selfEntries = scoped.filter((e) => e.username === username);
  const downlineEntries = scoped.filter((e) => e.username !== username);

  return {
    node,
    uplineChain,
    selfEntries,
    downlineEntries,
    allTeamEntries: scoped,
  };
}
