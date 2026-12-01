import {
  formatMemberAccount,
  formatMemberDisplayName,
  parseReimbursementMatrix,
  type RawTableParseResult,
} from '../../shared/reimbursement.ts';
import {
  REIMBURSEMENT_CATEGORIES,
  REIMBURSEMENT_CATEGORY_ORDER,
  type HierarchyTreeNode,
  type MemberDetailSummary,
  type ReimbursementAnalytics,
  type ReimbursementState,
} from '../../shared/reimbursementTypes.ts';
import { sanitizeFileNamePart } from './zip.ts';

export async function parseReimbursementExcelFile(
  file: File,
  batchLabel?: string,
): Promise<RawTableParseResult> {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('文件中未找到工作表');
  }
  const ws = wb.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    raw: false,
  });
  return parseReimbursementMatrix(matrix, file.name, batchLabel);
}

function flattenTreeForExcel(
  roots: HierarchyTreeNode[],
  aliases: Record<string, string>,
  maskPhone: boolean,
): Array<Array<string | number>> {
  const rows: Array<Array<string | number>> = [];

  function walk(node: HierarchyTreeNode) {
    const indent = '  '.repeat(node.depth);
    const levelTag = node.depth === 0 ? '根节点' : `L${node.depth}`;
    rows.push([
      `${indent}${formatMemberDisplayName(node.username, aliases, maskPhone)}`,
      levelTag,
      node.parentUsername
        ? formatMemberDisplayName(node.parentUsername, aliases, maskPhone)
        : '顶级',
      node.agentLine || '',
      node.descendantCount + 1,
      node.selfAmount,
      node.teamAmount,
      node.teamMealAmount,
      node.teamCount,
      node.teamByCategory.studio || 0,
      node.teamByCategory.support || 0,
      node.teamByCategory.supplies || 0,
      node.teamByCategory.marketing || 0,
      node.teamByCategory.redpacket || 0,
      node.teamByCategory.travel || 0,
    ]);
    for (const ch of node.children) {
      walk(ch);
    }
  }

  for (const r of roots) {
    walk(r);
  }
  return rows;
}

export async function exportFullReimbursementExcel(
  state: ReimbursementState,
  analytics: ReimbursementAnalytics,
  maskPhone: boolean,
): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  // Sheet 1: Hierarchy Team Rollup
  const treeHeader = [
    '成员账号 / 备注名（按上下级缩进）',
    '层级',
    '直属上级',
    '代理线',
    '整条线人数',
    '本人直接报销',
    '整条团队累计报销',
    '其中：餐费/聚餐报销',
    '团队有效笔数',
    '工作室费用/补贴',
    '个人/私人扶持',
    '水果/礼品/物资',
    '团建/市场推广',
    '红包/福利/补贴',
    '差旅/交通/住宿',
  ];
  const treeRows = flattenTreeForExcel(analytics.visibleRoots, state.aliases, maskPhone);
  const wsTree = XLSX.utils.aoa_to_sheet([treeHeader, ...treeRows]);
  XLSX.utils.book_append_sheet(wb, wsTree, '上下级团队报销汇总');

  // Sheet 2: Category Summary
  const catHeader = ['报销分类', '有效笔数', '冲销笔数', '原始发放金额', '冲销扣回金额', '净报销金额'];
  const catRows = REIMBURSEMENT_CATEGORY_ORDER.map((id) => {
    const item = analytics.categorySummaries[id];
    if (!item || (item.count === 0 && item.reversalCount === 0)) return null;
    return [
      REIMBURSEMENT_CATEGORIES[id].label,
      item.count,
      item.reversalCount,
      item.grossAmount,
      item.reversalAmount,
      item.netAmount,
    ];
  }).filter((r): r is Array<string | number> => r !== null);
  const wsCat = XLSX.utils.aoa_to_sheet([catHeader, ...catRows]);
  XLSX.utils.book_append_sheet(wb, wsCat, '报销分类汇总');

  // Sheet 3: Filtered Itemized Records
  const detailHeader = [
    '成员账号',
    '备注名',
    '直属上级',
    '代理线',
    '归并分类',
    '原始备注',
    '金额',
    '性质',
    '流水提现码',
  ];
  const detailRows = analytics.filteredEntries.map((e) => [
    formatMemberAccount(e.username, maskPhone),
    state.aliases[e.username] || '',
    e.parentUsername ? formatMemberDisplayName(e.parentUsername, state.aliases, maskPhone) : '',
    e.agentLine,
    REIMBURSEMENT_CATEGORIES[e.category]?.label || e.category,
    e.rawRemark,
    e.amount,
    e.isReversal ? '误发冲销扣回' : '正常报销',
    e.txCode,
  ]);
  const wsDetail = XLSX.utils.aoa_to_sheet([detailHeader, ...detailRows]);
  XLSX.utils.book_append_sheet(wb, wsDetail, '逐笔报销明细');

  const dateTag = new Date().toISOString().slice(0, 10);
  const fileBase = sanitizeFileNamePart(`报销与上下级汇总-${dateTag}`);
  XLSX.writeFile(wb, `${fileBase}.xlsx`);
}

export async function exportMemberTeamReimbursementExcel(
  state: ReimbursementState,
  detail: MemberDetailSummary,
  maskPhone: boolean,
): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  const leaderDisplay = formatMemberDisplayName(
    detail.node.username,
    state.aliases,
    maskPhone,
  );
  const chainText = detail.uplineChain
    .map((u) => formatMemberDisplayName(u.username, state.aliases, maskPhone))
    .join(' → ');

  // Sheet 1: Subtree Rollup for this Leader
  const overviewAoa: Array<Array<string | number>> = [
    [`${leaderDisplay} · 整条团队报销对账表`],
    [`完整上级链路：${chainText}`],
    [
      '本人直接报销',
      detail.node.selfAmount,
      '整条团队累计报销',
      detail.node.teamAmount,
      '其中餐费/聚餐',
      detail.node.teamMealAmount,
      '整条线成员数',
      detail.node.descendantCount + 1,
    ],
    [],
    [
      '成员账号 / 备注名（按上下级缩进）',
      '层级',
      '直属上级',
      '代理线',
      '整条线人数',
      '本人直接报销',
      '整条团队累计报销',
      '其中：餐费/聚餐报销',
      '团队有效笔数',
      '工作室费用/补贴',
      '个人/私人扶持',
      '水果/礼品/物资',
      '团建/市场推广',
      '红包/福利/补贴',
      '差旅/交通/住宿',
    ],
    ...flattenTreeForExcel([detail.node], state.aliases, maskPhone),
  ];
  const wsOverview = XLSX.utils.aoa_to_sheet(overviewAoa);
  XLSX.utils.book_append_sheet(wb, wsOverview, '团队层级汇总');

  // Sheet 2: Itemized entries under this leader (self + downline)
  const detailHeader = [
    '归属',
    '成员账号',
    '备注名',
    '直属上级',
    '归并分类',
    '原始备注',
    '金额',
    '性质',
    '流水提现码',
  ];
  const detailRows = detail.allTeamEntries.map((e) => [
    e.username === detail.node.username ? '本人' : '下级成员',
    formatMemberAccount(e.username, maskPhone),
    state.aliases[e.username] || '',
    e.parentUsername ? formatMemberDisplayName(e.parentUsername, state.aliases, maskPhone) : '',
    REIMBURSEMENT_CATEGORIES[e.category]?.label || e.category,
    e.rawRemark,
    e.amount,
    e.isReversal ? '误发冲销扣回' : '正常报销',
    e.txCode,
  ]);
  const wsDetail = XLSX.utils.aoa_to_sheet([detailHeader, ...detailRows]);
  XLSX.utils.book_append_sheet(wb, wsDetail, '团队逐笔报销明细');

  const dateTag = new Date().toISOString().slice(0, 10);
  const fileBase = sanitizeFileNamePart(`团队报销对账-${leaderDisplay}-${dateTag}`);
  XLSX.writeFile(wb, `${fileBase}.xlsx`);
}
