import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer, type AppServerHandle } from '../server/app.ts';
import {
  buildMemberDetailSummary,
  buildReimbursementAnalytics,
  classifyReimbursementRow,
  createEmptyReimbursementState,
  deleteReimbursementBatch,
  formatMemberAccount,
  mergeReimbursementImport,
  parseReimbursementMatrix,
  updateEntryCategory,
  updateMemberAlias,
} from '../shared/reimbursement.ts';
import { DEFAULT_EXPENSE_CATEGORIES } from '../shared/reimbursementTypes.ts';

describe('reimbursement classification & 2-pass hierarchy tree engine', () => {
  it('merges 聚餐报销 and 餐费 into meal, detects clawbacks, and guards against misclassifying rewards/advances', () => {
    expect(classifyReimbursementRow('餐费', 'addhand')).toEqual({
      category: 'meal',
      isReversal: false,
    });
    expect(classifyReimbursementRow('聚餐报销', 'addhand')).toEqual({
      category: 'meal',
      isReversal: false,
    });
    expect(classifyReimbursementRow('聚餐费用【聚餐报销】', 'addhand')).toEqual({
      category: 'meal',
      isReversal: false,
    });
    expect(classifyReimbursementRow('餐费(彩金)', 'subhand')).toEqual({
      category: 'meal',
      isReversal: true,
    });

    // Guard: sharing reward containing "聚餐" must be bonus, NOT meal
    expect(classifyReimbursementRow('首次聚餐分享奖励', 'addhand')).toEqual({
      category: 'bonus',
      isReversal: false,
    });
    expect(classifyReimbursementRow('首次分享朋友圈奖励', 'addhand')).toEqual({
      category: 'bonus',
      isReversal: false,
    });

    // Guard: advance loan containing "扶持" ("扶持垫资") must be excluded, NOT support
    expect(classifyReimbursementRow('扶持垫资', 'addhand')).toBeNull();
    expect(classifyReimbursementRow('配资', 'addhand')).toBeNull();
    expect(classifyReimbursementRow('补亏损', 'addhand')).toBeNull();
    expect(classifyReimbursementRow('体验金', 'addhand')).toBeNull();
    expect(classifyReimbursementRow('2125820999105646592(彩金)', 'subhand')).toBeNull();

    // Other expense buckets
    expect(classifyReimbursementRow('工作室费用', 'addhand')?.category).toBe('studio');
    expect(classifyReimbursementRow('叶总代充【酒店费用】', 'addhand')?.category).toBe('travel');
    expect(classifyReimbursementRow('水果费用（10箱）', 'addhand')?.category).toBe('supplies');
    expect(classifyReimbursementRow('私人扶持', 'addhand')?.category).toBe('support');
    expect(classifyReimbursementRow('生日红包', 'addhand')?.category).toBe('redpacket');
    expect(classifyReimbursementRow('团建费用', 'addhand')?.category).toBe('marketing');
    expect(classifyReimbursementRow('讲师工资', 'addhand')?.category).toBe('salary');
  });

  it('builds unbroken multi-level tree across 0-expense intermediate uplines, merges meal categories, and deduplicates repeat imports', () => {
    const matrix: unknown[][] = [
      ['备注', '提现码', '用户ID', '用户名', '类型', '提现金额', '金额', '所属上级', '代理线'],
      // L1 leader with studio + dining
      ['工作室费用', '2127001000000000001', '1001', '13800000001', 'addhand', '10000.00', '20000', '代理01A线', '代理A线'],
      ['聚餐报销', '2127001000000000002', '1001', '13800000001', 'addhand', '600.00', '20600', '代理01A线', '代理A线'],
      // L2 intermediate upline has ONLY a trading row (0 reimbursement!) - must NOT break hierarchy!
      ['补亏损', '2127001000000000003', '1002', '13800000002', 'addhand', '80.00', '15080', '13800000001', '代理A线'],
      // L3 member has 2 meal rows + 1 overpaid meal reversal with leading tab!
      ['餐费', '2127001000000000004', '1003', '13800000003', 'addhand', '500.00', '15580', '13800000002', '代理A线'],
      ['餐费', '2127001000000000005', '1003', '13800000003', 'addhand', '500.00', '16080', '13800000002', '代理A线'],
      ['餐费(彩金)', '2127001000000000006', '1003', '13800000003', 'subhand', '\t-500.00', '15580', '13800000002', '代理A线'],
      // Business reward should stay separate by default
      ['推荐奖励', '2127001000000000007', '1003', '13800000003', 'addhand', '2000.00', '17580', '13800000002', '代理A线'],
    ];

    const parsed = parseReimbursementMatrix(matrix, 'demo.xlsx', '测试批次1');
    expect(parsed.payload.totalRowsScanned).toBe(7);
    expect(Object.keys(parsed.payload.members)).toHaveLength(3);
    expect(parsed.payload.entries).toHaveLength(6); // 补亏损 excluded

    // First import
    const m1 = mergeReimbursementImport(createEmptyReimbursementState(), parsed.payload, 'merge');
    expect(m1.entriesAdded).toBe(6);
    expect(m1.duplicatesSkipped).toBe(0);

    // Repeat import of exact same file -> 0 added, 6 duplicates skipped!
    const m2 = mergeReimbursementImport(m1.nextState, parsed.payload, 'merge');
    expect(m2.entriesAdded).toBe(0);
    expect(m2.duplicatesSkipped).toBe(6);

    // Analytics with default expense categories + deduct reversals ON
    const filters = {
      enabledCategories: [...DEFAULT_EXPENSE_CATEGORIES],
      deductReversals: true,
      batchId: 'all',
      searchQuery: '',
      onlyBranchesWithAmount: true,
    };
    const analytics = buildReimbursementAnalytics(m1.nextState, filters);

    // Net total: 10000 (studio) + 600 (聚餐报销) + 500 + 500 - 500 (餐费+冲销) = 11100
    expect(analytics.totalAmount).toBe(11100);
    // Merged meal total: 600 + 500 + 500 - 500 = 1100
    expect(analytics.mealAmount).toBe(1100);
    // Hierarchy unbroken: 代理01A线 -> 13800000001 -> 13800000002 -> 13800000003
    expect(analytics.maxDepth).toBe(4);
    const l1 = analytics.allNodesByUsername['13800000001'];
    const l2 = analytics.allNodesByUsername['13800000002'];
    const l3 = analytics.allNodesByUsername['13800000003'];
    expect(l1.selfAmount).toBe(10600);
    expect(l1.teamAmount).toBe(11100);
    expect(l1.teamMealAmount).toBe(1100);
    expect(l2.selfAmount).toBe(0); // passthrough upline preserved!
    expect(l2.teamAmount).toBe(500);
    expect(l3.selfAmount).toBe(500);

    // Member detail upline chain
    const detail = buildMemberDetailSummary(m1.nextState, analytics, '13800000003', filters);
    expect(detail?.uplineChain.map((u) => u.username)).toEqual([
      '代理01A线',
      '13800000001',
      '13800000002',
      '13800000003',
    ]);

    // Turn off deductReversals -> gross meal becomes 1600, total 11600
    const grossAnalytics = buildReimbursementAnalytics(m1.nextState, {
      ...filters,
      deductReversals: false,
    });
    expect(grossAnalytics.totalAmount).toBe(11600);
    expect(grossAnalytics.mealAmount).toBe(1600);

    // Phone masking & alias & category override & batch delete
    expect(formatMemberAccount('13800000001', true)).toBe('138****0001');
    expect(formatMemberAccount('代理01A线', true)).toBe('代理01A线');
    const aliased = updateMemberAlias(m1.nextState, '13800000001', '张总·1队');
    expect(aliased.aliases['13800000001']).toBe('张总·1队');
    const recat = updateEntryCategory(aliased, aliased.entries[0].id, 'excluded');
    expect(recat.entries[0].category).toBe('excluded');
    const deleted = deleteReimbursementBatch(recat, m1.batchId);
    expect(deleted.entries).toHaveLength(0);
    expect(deleted.aliases['13800000001']).toBe('张总·1队'); // aliases preserved
  });

  it('excludes opening capital 扶持, routes awards to bonus, pairs unnamed/numeric subhand reversals, and focuses single-account meal totals (v2.4.1)', () => {
    // Default pure reimbursement scope has 5 expense categories + other (no support/redpacket)
    expect(DEFAULT_EXPENSE_CATEGORIES).toEqual([
      'meal',
      'studio',
      'supplies',
      'marketing',
      'travel',
      'other',
    ]);

    // Opening capital "扶持" (bal === amount >= 10000) excluded; non-opening "扶持" kept as support
    expect(
      classifyReimbursementRow('扶持', 'addhand', { amount: 12000, balanceAfter: 12000 }),
    ).toBeNull();
    expect(
      classifyReimbursementRow('扶持', 'addhand', { amount: 12000, balanceAfter: 25000 }),
    )?.toEqual({ category: 'support', isReversal: false });

    // Support awards route to bonus, hybrid expense remarks stay in actual expense category
    expect(classifyReimbursementRow('扶持奖励【私下扶持】', 'addhand')).toEqual({
      category: 'bonus',
      isReversal: false,
    });
    expect(classifyReimbursementRow('个人达成奖【私人扶持】', 'addhand')).toEqual({
      category: 'bonus',
      isReversal: false,
    });
    expect(classifyReimbursementRow('聚餐报销【私人扶持】', 'addhand')).toEqual({
      category: 'meal',
      isReversal: false,
    });
    expect(classifyReimbursementRow('推荐奖励(彩金)', 'subhand')).toEqual({
      category: 'bonus',
      isReversal: true,
    });

    const matrix: unknown[][] = [
      ['备注', '提现码', '用户ID', '用户名', '类型', '提现金额', '金额', '所属上级', '代理线'],
      // Unnamed/numeric subhand reversal 42 seconds after overpaid meal (balance continuity exact!)
      ['2125599841114525696(彩金)', '2125599841135497216', '2003', '13600000003', 'subhand', '\t-665.00', '41540.51', '13600000002', '代理A线'],
      ['餐费', '2125599667352899584', '2003', '13600000003', 'addhand', '665.00', '42205.51', '13600000002', '代理A线'],
      ['餐费', '2125598520638574592', '2003', '13600000003', 'addhand', '670.00', '41540.51', '13600000002', '代理A线'],
      // L2 intermediate member with meal
      ['聚餐报销', '2125590000000000001', '2002', '13600000002', 'addhand', '330.00', '10330.00', '13600000001', '代理A线'],
      // L1 leader: opening capital 扶持 12000 (excluded) + personal support +572 reversed by "(彩金)" -572 + meal 500 + studio 1000
      ['(彩金)', '2126478826404974592', '2001', '13600000001', 'subhand', '\t-572.00', '15343.94', '代理01A线', '代理A线'],
      ['叶总代充（个人扶持）', '2126341547187376128', '2001', '13600000001', 'addhand', '572.00', '15915.94', '代理01A线', '代理A线'],
      ['聚餐报销', '2125580000000000001', '2001', '13600000001', 'addhand', '500.00', '15000.00', '代理01A线', '代理A线'],
      ['工作室费用', '2125570000000000001', '2001', '13600000001', 'addhand', '1000.00', '14500.00', '代理01A线', '代理A线'],
      ['扶持', '2123690160125251584', '2001', '13600000001', 'addhand', '12000.00', '12000.00', '代理01A线', '代理A线'],
    ];

    const parsed = parseReimbursementMatrix(matrix, 'v241.xlsx', 'V241批次');
    const merged = mergeReimbursementImport(
      createEmptyReimbursementState(),
      parsed.payload,
      'replace',
    );
    const aliased = updateMemberAlias(merged.nextState, '13600000001', '测试一队');

    // Default 5-cat total: meal (670 + 665 - 665 + 330 + 500 = 1500) + studio (1000) = 2500
    const base = buildReimbursementAnalytics(aliased, {
      enabledCategories: [...DEFAULT_EXPENSE_CATEGORIES],
      deductReversals: true,
      batchId: 'all',
      searchQuery: '',
      onlyBranchesWithAmount: true,
    });
    expect(base.totalAmount).toBe(2500);
    expect(base.mealAmount).toBe(1500);
    // Support net is 0 because +572 was paired & cancelled by "(彩金)" -572, and 12000 opening capital was excluded!
    expect(base.categorySummaries.support.netAmount).toBe(0);
    expect(base.categorySummaries.support.reversalCount).toBe(1);

    // Search L1 leader by alias -> focusedAccount locked, meal totals accurate even if meal pill unchecked, full L1->L2->L3 subtree preserved!
    const searched = buildReimbursementAnalytics(aliased, {
      enabledCategories: ['studio'], // meal unchecked!
      deductReversals: true,
      batchId: 'all',
      searchQuery: '测试一队',
      onlyBranchesWithAmount: false,
    });
    expect(searched.focusedAccount?.username).toBe('13600000001');
    expect(searched.focusedAccount?.selfMealTotalAlways).toBe(500);
    expect(searched.focusedAccount?.selfMealCountAlways).toBe(1);
    expect(searched.focusedAccount?.teamMealTotalAlways).toBe(1500);
    expect(searched.focusedAccount?.teamMealCountAlways).toBe(4);
    expect(searched.focusedAccount?.teamMealReversalCountAlways).toBe(1);

    // Verify full L3 descendant preserved under L1 in visibleRoots
    const visibleL1 = searched.visibleRoots[0]?.children[0];
    expect(visibleL1?.username).toBe('13600000001');
    expect(visibleL1?.children[0]?.username).toBe('13600000002');
    expect(visibleL1?.children[0]?.children[0]?.username).toBe('13600000003');

    // Searching a remark keyword ("工作室") must NOT trigger a fake focusedAccount
    const remarkSearch = buildReimbursementAnalytics(aliased, {
      enabledCategories: [...DEFAULT_EXPENSE_CATEGORIES],
      deductReversals: true,
      batchId: 'all',
      searchQuery: '工作室',
      onlyBranchesWithAmount: true,
    });
    expect(remarkSearch.focusedAccount).toBeNull();
  });
});

describe('server /api/reimbursements SQLite isolation & CRUD', () => {
  let handle: AppServerHandle | null = null;
  let tmpDir = '';

  afterEach(async () => {
    if (handle) {
      await handle.close();
      handle = null;
    }
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('persists reimbursement imports, aliases, category updates, and batch deletes without touching workbook_state', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yield-reimb-test-'));
    handle = createAppServer({ dataDir: tmpDir });
    await new Promise<void>((resolve) => handle!.server.listen(0, '127.0.0.1', resolve));
    const addr = handle.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    // Snapshot workbook before
    const wbBefore = await fetch(`${base}/api/workbook`).then((r) => r.json());
    expect(wbBefore.version).toBe(1);

    // Import synthetic data
    const parsed = parseReimbursementMatrix(
      [
        ['备注', '提现码', '用户ID', '用户名', '类型', '提现金额', '金额', '所属上级', '代理线'],
        ['餐费', '9001', '1', '13900000001', 'addhand', '320.00', '10320', '代理01A线', '代理A线'],
        ['聚餐报销', '9002', '2', '13900000002', 'addhand', '680.00', '10680', '13900000001', '代理A线'],
      ],
      'unit.xlsx',
      '单元测试批',
    );

    const impRes = await fetch(`${base}/api/reimbursements/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'test-client' },
      body: JSON.stringify({ payload: parsed.payload, mode: 'merge' }),
    }).then((r) => r.json());

    expect(impRes.version).toBe(1);
    expect(impRes.entriesAdded).toBe(2);
    expect(impRes.state.entries).toHaveLength(2);

    // Update alias
    const aliasRes = await fetch(`${base}/api/reimbursements/alias`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: '13900000001', alias: '测试团队长' }),
    }).then((r) => r.json());
    expect(aliasRes.state.aliases['13900000001']).toBe('测试团队长');

    // Recategorize first entry
    const entryId = aliasRes.state.entries[0].id as string;
    const patchRes = await fetch(
      `${base}/api/reimbursements/entry/${encodeURIComponent(entryId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'marketing' }),
      },
    ).then((r) => r.json());
    expect(patchRes.state.entries[0].category).toBe('marketing');

    // Delete batch
    const delRes = await fetch(
      `${base}/api/reimbursements/batch/${encodeURIComponent(impRes.batchId)}`,
      { method: 'DELETE' },
    ).then((r) => r.json());
    expect(delRes.state.entries).toHaveLength(0);

    // Confirm workbook_state was 100% untouched!
    const wbAfter = await fetch(`${base}/api/workbook`).then((r) => r.json());
    expect(wbAfter.version).toBe(1);
    expect(wbAfter.workbook.months.length).toBe(wbBefore.workbook.months.length);
  });
});
