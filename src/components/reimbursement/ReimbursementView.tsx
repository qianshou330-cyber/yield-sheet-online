import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  GitBranch,
  Image as ImageIcon,
  Layers,
  List,
  Network,
  Pencil,
  Presentation,
  ReceiptText,
  Search,
  Table2,
  Trophy,
  Upload,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import {
  buildMemberDetailSummary,
  buildReimbursementAnalytics,
  formatMemberAccount,
  formatMemberDisplayName,
} from '../../../shared/reimbursement.ts';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  REIMBURSEMENT_CATEGORIES,
  REIMBURSEMENT_CATEGORY_ORDER,
  type HierarchyTreeNode,
  type ParsedReimbursementImportPayload,
  type ReimbursementCategoryId,
  type ReimbursementFilterOptions,
  type ReimbursementImportMode,
  type ReimbursementState,
} from '../../../shared/reimbursementTypes.ts';
import type { StorageConnectionInfo } from '../../api/client.ts';
import { reimbursementApi } from '../../api/reimbursementClient.ts';
import { exportElementToPng } from '../../utils/export.ts';
import { formatMoney } from '../../utils/format.ts';
import {
  exportFullReimbursementExcel,
  exportMemberTeamReimbursementExcel,
} from '../../utils/reimbursementExcel.ts';
import type { AppTheme } from '../report/ReportDocument.tsx';
import { ReimbursementImportModal } from './ReimbursementImportModal.tsx';

type ViewTab = 'tree' | 'ranking' | 'entries';
type RankingMode = 'team' | 'personal';
type DrawerTab = 'all' | 'self' | 'downline';
type AliasEditSource = 'tree' | 'drawer' | 'ranking' | 'focus';

interface ReimbursementViewProps {
  connection: StorageConnectionInfo;
  theme: AppTheme;
  onToggleTheme: () => void;
  onSwitchView: (mode: 'edit' | 'mindmap' | 'report' | 'reimbursement') => void;
  onNotify: (msg: string) => void;
  remoteSyncNonce: number;
}

const EXPENSE_PILL_IDS: ReimbursementCategoryId[] = [
  'meal',
  'studio',
  'supplies',
  'marketing',
  'travel',
  'other',
];

const OPTIONAL_PILL_IDS: ReimbursementCategoryId[] = [
  'support',
  'redpacket',
  'salary',
  'bonus',
];

function isImeEnter(e: React.KeyboardEvent<HTMLInputElement>): boolean {
  const native = e.nativeEvent as KeyboardEvent & { keyCode?: number };
  return e.key === 'Enter' && !native.isComposing && native.keyCode !== 229;
}

export function ReimbursementView({
  connection,
  theme,
  onToggleTheme,
  onSwitchView,
  onNotify,
  remoteSyncNonce,
}: ReimbursementViewProps) {
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<ReimbursementState>({
    batches: [],
    members: {},
    aliases: {},
    entries: [],
  });

  const [activeTab, setActiveTab] = useState<ViewTab>('tree');
  const [rankingMode, setRankingMode] = useState<RankingMode>('team');
  const [enabledCategories, setEnabledCategories] = useState<ReimbursementCategoryId[]>(
    () => [...DEFAULT_EXPENSE_CATEGORIES],
  );
  const [deductReversals, setDeductReversals] = useState(true);
  const [batchId, setBatchId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [focusedOverrideUser, setFocusedOverrideUser] = useState<string | null>(null);
  const [onlyBranchesWithAmount, setOnlyBranchesWithAmount] = useState(true);
  const [maskPhone, setMaskPhone] = useState(false);

  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(() => new Set());
  const [selectedUsername, setSelectedUsername] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('all');
  const [drawerOnlyMeal, setDrawerOnlyMeal] = useState(false);
  const [editingAlias, setEditingAlias] = useState<{
    username: string;
    source: AliasEditSource;
  } | null>(null);
  const [aliasDraft, setAliasDraft] = useState('');
  const [savingAlias, setSavingAlias] = useState(false);
  const [entryVisibleLimit, setEntryVisibleLimit] = useState(120);

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);

  const exportCanvasRef = useRef<HTMLDivElement>(null);
  const memberExportRef = useRef<HTMLDivElement>(null);
  const hasInitializedExpandRef = useRef(false);

  const loadSnapshot = useCallback(async () => {
    try {
      const snap = await reimbursementApi.getSnapshot(connection);
      setVersion(snap.version);
      setState(snap.state);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '读取报销统计数据失败');
    } finally {
      setLoading(false);
    }
  }, [connection, onNotify]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot, remoteSyncNonce]);

  const filters: ReimbursementFilterOptions = useMemo(
    () => ({
      enabledCategories,
      deductReversals,
      batchId,
      searchQuery,
      onlyBranchesWithAmount,
    }),
    [enabledCategories, deductReversals, batchId, searchQuery, onlyBranchesWithAmount],
  );

  const analytics = useMemo(
    () => buildReimbursementAnalytics(state, filters),
    [state, filters],
  );

  // Active focused single account when searching by phone / alias / userId
  const activeFocusedNode = useMemo(() => {
    if (!analytics.focusedAccount) return null;
    if (focusedOverrideUser) {
      const candidate = analytics.matchedAccounts.find(
        (n) => n.username === focusedOverrideUser,
      );
      if (candidate) return candidate;
    }
    return analytics.focusedAccount;
  }, [analytics.focusedAccount, analytics.matchedAccounts, focusedOverrideUser]);

  const activeFocusedUplineChain = useMemo(() => {
    if (!activeFocusedNode) return [];
    const chain: Array<{ username: string; alias: string; depth: number }> = [];
    const seen = new Set<string>();
    let cur: HierarchyTreeNode | undefined = activeFocusedNode;
    while (cur && !seen.has(cur.username)) {
      seen.add(cur.username);
      chain.unshift({
        username: cur.username,
        alias: cur.alias,
        depth: cur.depth,
      });
      cur = cur.parentUsername
        ? analytics.allNodesByUsername[cur.parentUsername]
        : undefined;
    }
    return chain;
  }, [activeFocusedNode, analytics.allNodesByUsername]);

  // Auto-expand root nodes (depth 0) on first load so L1 team leaders are immediately visible
  useEffect(() => {
    if (hasInitializedExpandRef.current) return;
    if (analytics.roots.length > 0) {
      hasInitializedExpandRef.current = true;
      setExpandedNodes(new Set(analytics.roots.map((r) => r.username)));
    }
  }, [analytics.roots]);

  // Escape closes drawer (when import modal is closed and no alias input is focused)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape' && selectedUsername && !importModalOpen) {
        setEditingAlias(null);
        setSelectedUsername(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedUsername, importModalOpen]);

  const existingDedupeKeys = useMemo(
    () => new Set(state.entries.map((e) => e.dedupeKey)),
    [state.entries],
  );

  const selectedDetail = useMemo(() => {
    if (!selectedUsername) return null;
    return buildMemberDetailSummary(state, analytics, selectedUsername, filters);
  }, [selectedUsername, state, analytics, filters]);

  const openMemberDrawer = useCallback(
    (username: string, tab: DrawerTab = 'all', onlyMeal = false) => {
      setEditingAlias(null);
      setSelectedUsername(username);
      setDrawerTab(tab);
      setDrawerOnlyMeal(onlyMeal);
      if (onlyMeal) {
        setEnabledCategories((prev) =>
          prev.includes('meal') ? prev : ['meal', ...prev],
        );
      }
    },
    [],
  );

  const toggleCategory = (catId: ReimbursementCategoryId) => {
    setEnabledCategories((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId],
    );
  };

  const expandToDepth = (maxDepthInclusive: number) => {
    const next = new Set<string>();
    function walk(node: HierarchyTreeNode) {
      if (node.depth < maxDepthInclusive && node.children.length > 0) {
        next.add(node.username);
        for (const ch of node.children) walk(ch);
      }
    }
    for (const r of analytics.visibleRoots) walk(r);
    setExpandedNodes(next);
  };

  const toggleExpandNode = (username: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(username)) next.delete(username);
      else next.add(username);
      return next;
    });
  };

  const handleImport = async (
    payload: ParsedReimbursementImportPayload,
    mode: ReimbursementImportMode,
  ) => {
    const res = await reimbursementApi.importPayload(connection, payload, mode);
    setVersion(res.version);
    setState(res.state);
    hasInitializedExpandRef.current = false;
    onNotify(
      `导入完成「${payload.batchLabel}」：新增 ${res.entriesAdded} 笔报销记录` +
        (res.duplicatesSkipped > 0 ? `（自动去重跳过 ${res.duplicatesSkipped} 笔）` : ''),
    );
  };

  const handleDeleteBatch = async (targetBatchId: string) => {
    const res = await reimbursementApi.deleteBatch(connection, targetBatchId);
    setVersion(res.version);
    setState(res.state);
    if (batchId === targetBatchId) setBatchId('all');
    onNotify('已撤销删除该导入批次');
  };

  const handleClearAll = async () => {
    const res = await reimbursementApi.clearAll(connection, true);
    setVersion(res.version);
    setState(res.state);
    setBatchId('all');
    setSelectedUsername(null);
    onNotify('已清空报销统计记录（已保留成员中文备注名，收益表零受影响）');
  };

  const startEditAlias = (
    username: string,
    currentAlias: string,
    source: AliasEditSource,
  ) => {
    setEditingAlias({ username, source });
    setAliasDraft(currentAlias);
  };

  const commitAlias = async (username: string, overrideValue?: string) => {
    if (savingAlias) return;
    const nextVal = (overrideValue !== undefined ? overrideValue : aliasDraft).trim();
    const prevVal = state.aliases[username] || '';
    setEditingAlias(null);
    if (nextVal === prevVal) return;
    setSavingAlias(true);
    try {
      const res = await reimbursementApi.setAlias(connection, username, nextVal);
      setVersion(res.version);
      setState(res.state);
      onNotify(
        nextVal
          ? `已将 ${formatMemberAccount(username, maskPhone)} 备注为「${nextVal}」`
          : `已清除 ${formatMemberAccount(username, maskPhone)} 的备注名`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存备注名失败');
    } finally {
      setSavingAlias(false);
    }
  };

  const handleRecategorizeEntry = async (
    entryId: string,
    nextCategory: ReimbursementCategoryId,
  ) => {
    try {
      const res = await reimbursementApi.updateEntryCategory(
        connection,
        entryId,
        nextCategory,
      );
      setVersion(res.version);
      setState(res.state);
      onNotify(`已将该笔记录调整为「${REIMBURSEMENT_CATEGORIES[nextCategory].label}」`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '更新分类失败');
    }
  };

  const handleExportFullPng = async () => {
    if (!exportCanvasRef.current || exportingPng) return;
    setExportingPng(true);
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      await exportElementToPng(exportCanvasRef.current, `报销与上下级统计汇总-${dateTag}`, {
        backgroundColor: theme === 'obsidian' ? '#101113' : '#ffffff',
      });
      onNotify('2x 超清报销统计汇总长图 (PNG) 已生成下载');
    } catch {
      onNotify('生成报销统计图片失败，请稍后重试');
    } finally {
      setExportingPng(false);
    }
  };

  const handleExportMemberPng = async () => {
    if (!memberExportRef.current || !selectedDetail || exportingPng) return;
    setExportingPng(true);
    try {
      const label = formatMemberDisplayName(
        selectedDetail.node.username,
        state.aliases,
        maskPhone,
      );
      const dateTag = new Date().toISOString().slice(0, 10);
      await exportElementToPng(memberExportRef.current, `团队报销对账-${label}-${dateTag}`, {
        fixedWidth: 820,
        backgroundColor: theme === 'obsidian' ? '#14161a' : '#ffffff',
      });
      onNotify(`已导出「${label}」整条团队 2x 超清对账图 (PNG)`);
    } catch {
      onNotify('导出团队对账图失败，请稍后重试');
    } finally {
      setExportingPng(false);
    }
  };

  const isOnlyMealMode =
    enabledCategories.length === 1 && enabledCategories[0] === 'meal';

  const maxTreeAmount = useMemo(() => {
    let m = 1;
    for (const n of Object.values(analytics.allNodesByUsername)) {
      if (n.depth === 1 && n.teamAmount > m) m = n.teamAmount;
    }
    return m;
  }, [analytics.allNodesByUsername]);

  const rankingList =
    rankingMode === 'team' ? analytics.teamRanking : analytics.personalRanking;
  const rankingMax = Math.max(
    1,
    rankingList[0]
      ? rankingMode === 'team'
        ? rankingList[0].teamAmount
        : rankingList[0].selfAmount
      : 1,
  );

  // Recursive Tree Table Row Renderer
  const renderTreeRows = (nodes: HierarchyTreeNode[]): React.ReactNode => {
    const forceExpandForSearch = searchQuery.trim().length > 0;
    return nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const isExpanded = forceExpandForSearch || expandedNodes.has(node.username);
      const isSelected = selectedUsername === node.username;
      const isSearchHit = Boolean(searchQuery.trim() && node.directAccountMatch);
      const barPct =
        node.depth === 0
          ? 100
          : Math.max(3, Math.min(100, (Math.max(0, node.teamAmount) / maxTreeAmount) * 100));

      const topCats = (
        Object.entries(node.teamByCategory) as Array<[ReimbursementCategoryId, number]>
      )
        .filter(([, v]) => v !== 0)
        .sort((a, b) => {
          if (a[0] === 'meal') return -1;
          if (b[0] === 'meal') return 1;
          return Math.abs(b[1]) - Math.abs(a[1]);
        })
        .slice(0, 3);

      const isEditingThis =
        editingAlias?.source === 'tree' && editingAlias.username === node.username;

      return (
        <Fragment key={node.username}>
          <tr
            className={`reimb-tree-row depth-${Math.min(node.depth, 6)} ${
              isSelected ? 'selected' : ''
            } ${isSearchHit ? 'is-search-hit' : ''} ${
              node.selfAmount === 0 && node.teamAmount > 0 ? 'is-passthrough' : ''
            }`}
            onClick={() => openMemberDrawer(node.username, 'all', false)}
          >
            {/* Hierarchy Account Column */}
            <td className="reimb-col-member">
              <div
                className="reimb-tree-cell"
                style={{ paddingLeft: `${10 + node.depth * 22}px` }}
              >
                {node.depth > 0 && <span className="reimb-tree-guide" aria-hidden="true" />}
                {hasChildren ? (
                  <button
                    type="button"
                    className="reimb-expand-btn"
                    aria-label={isExpanded ? '折叠下级' : '展开下级'}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleExpandNode(node.username);
                    }}
                  >
                    {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                ) : (
                  <span className="reimb-leaf-dot" aria-hidden="true" />
                )}

                <span className={`reimb-level-tag level-${Math.min(node.depth, 4)}`}>
                  {node.depth === 0 ? '根节点' : `L${node.depth}`}
                </span>

                {isEditingThis ? (
                  <div
                    className="reimb-alias-editor"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      className="reimb-alias-input"
                      value={aliasDraft}
                      placeholder="输入备注名（如 张总·1队）"
                      autoFocus
                      onChange={(e) => setAliasDraft(e.target.value)}
                      onBlur={() => void commitAlias(node.username)}
                      onKeyDown={(e) => {
                        if (isImeEnter(e)) {
                          e.preventDefault();
                          void commitAlias(node.username);
                        } else if (e.key === 'Escape') {
                          e.stopPropagation();
                          setEditingAlias(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="reimb-alias-ok"
                      aria-label="保存备注名"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void commitAlias(node.username)}
                    >
                      <Check size={12} />
                    </button>
                  </div>
                ) : (
                  <div className="reimb-member-name-wrap">
                    {node.alias ? (
                      <>
                        <strong className="reimb-member-alias">{node.alias}</strong>
                        <span className="reimb-member-phone tabular-nums">
                          {formatMemberAccount(node.username, maskPhone)}
                        </span>
                      </>
                    ) : (
                      <strong className="reimb-member-phone-main tabular-nums">
                        {formatMemberAccount(node.username, maskPhone)}
                      </strong>
                    )}
                    <button
                      type="button"
                      className="reimb-alias-btn hide-on-export"
                      title="给该账号起中文备注名（全员同步可见）"
                      aria-label={`备注 ${node.username}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        startEditAlias(node.username, node.alias, 'tree');
                      }}
                    >
                      <Pencil size={11} />
                    </button>
                  </div>
                )}
              </div>
            </td>

            {/* Direct / Team Size */}
            <td className="reimb-col-num tabular-nums">
              <span className="reimb-size-pill">
                {node.descendantCount > 0
                  ? `${node.descendantCount + 1} 人`
                  : '1 人'}
              </span>
              {node.directChildCount > 0 && (
                <span className="reimb-size-sub">直属 {node.directChildCount}</span>
              )}
            </td>

            {/* Merged Meal / Group Dining Column (FIRST amount column, dual-line: team + self!) */}
            <td className="reimb-col-num reimb-col-meal tabular-nums">
              {node.teamMealAmount !== 0 || node.selfMealAmount !== 0 ? (
                <div className="reimb-money-cell">
                  <span className="reimb-meal-val">
                    ¥{formatMoney(node.teamMealAmount)}
                  </span>
                  {node.descendantCount > 0 ? (
                    <small className="reimb-meal-self-sub">
                      本人 ¥{formatMoney(node.selfMealAmount)}
                      {node.selfMealCount > 0 ? ` · ${node.selfMealCount}笔` : ''}
                    </small>
                  ) : (
                    <small>{node.selfMealCount} 笔</small>
                  )}
                </div>
              ) : (
                <span className="empty-dash">—</span>
              )}
            </td>

            {/* Direct Self Reimbursement */}
            <td className="reimb-col-num tabular-nums">
              {node.selfCount > 0 || node.selfAmount !== 0 ? (
                <div className="reimb-money-cell">
                  <span>¥{formatMoney(node.selfAmount)}</span>
                  <small>{node.selfCount} 笔</small>
                </div>
              ) : (
                <span className="reimb-passthrough-tag">经手上级 · ¥0</span>
              )}
            </td>

            {/* Team Total Rollup */}
            <td className="reimb-col-team tabular-nums">
              <div className="reimb-team-val-row">
                <strong className="reimb-team-amount">
                  ¥{formatMoney(node.teamAmount)}
                </strong>
                <small>{node.teamCount} 笔</small>
              </div>
              <div className="reimb-mini-track">
                <div className="reimb-mini-fill" style={{ width: `${barPct}%` }} />
              </div>
            </td>

            {/* Category Breakdown Pills */}
            <td className="reimb-col-cats">
              <div className="reimb-row-cat-list tabular-nums">
                {topCats.map(([cid, amt]) => (
                  <span key={cid} className="reimb-row-cat-tag">
                    <span
                      className="reimb-dot"
                      style={{ background: REIMBURSEMENT_CATEGORIES[cid].color }}
                    />
                    <span>{REIMBURSEMENT_CATEGORIES[cid].shortLabel}</span>
                    <strong>¥{formatMoney(amt)}</strong>
                  </span>
                ))}
              </div>
            </td>
          </tr>

          {hasChildren && isExpanded && renderTreeRows(node.children)}
        </Fragment>
      );
    });
  };

  const drawerScopedEntries = useMemo(() => {
    if (!selectedDetail) return [];
    if (drawerTab === 'self') return selectedDetail.selfEntries;
    if (drawerTab === 'downline') return selectedDetail.downlineEntries;
    return selectedDetail.allTeamEntries;
  }, [selectedDetail, drawerTab]);

  const drawerMealCount = useMemo(
    () => drawerScopedEntries.filter((e) => e.category === 'meal').length,
    [drawerScopedEntries],
  );

  const drawerEntries = useMemo(() => {
    if (!drawerOnlyMeal) return drawerScopedEntries;
    return drawerScopedEntries.filter((e) => e.category === 'meal');
  }, [drawerScopedEntries, drawerOnlyMeal]);

  return (
    <div className="reimb-page-shell">
      {/* Top Floating Navigation & Action Bar */}
      <header className="reimb-topbar">
        <div className="reimb-topbar-left">
          <div className="reimb-brand-badge" aria-hidden="true">
            <ReceiptText size={17} />
          </div>
          <div className="reimb-brand-text">
            <h1>报销与上下级统计</h1>
            <span className="tabular-nums">
              聚餐报销与餐费自动合并 · 实时同步 v{version}
            </span>
          </div>

          <div className="reimb-view-switch" role="tablist" aria-label="系统主视图切换">
            <button
              type="button"
              id="reimb-nav-edit"
              className="reimb-nav-btn"
              onClick={() => onSwitchView('edit')}
            >
              <Table2 size={13} />
              <span>在线填表</span>
            </button>
            <button
              type="button"
              id="reimb-nav-mindmap"
              className="reimb-nav-btn"
              onClick={() => onSwitchView('mindmap')}
            >
              <GitBranch size={13} />
              <span>收益脑图</span>
            </button>
            <button
              type="button"
              id="reimb-nav-report"
              className="reimb-nav-btn"
              onClick={() => onSwitchView('report')}
            >
              <Presentation size={13} />
              <span>客户汇报</span>
            </button>
            <button
              type="button"
              id="reimb-nav-reimbursement"
              className="reimb-nav-btn active"
              aria-selected="true"
            >
              <ReceiptText size={13} />
              <span>报销统计</span>
            </button>
          </div>
        </div>

        <div className="reimb-topbar-right">
          <button
            type="button"
            id="reimb-open-import-btn"
            className="header-btn header-btn-gold"
            onClick={() => setImportModalOpen(true)}
          >
            <Upload size={14} />
            <span>导入 Excel / 批次管理</span>
          </button>

          {state.entries.length > 0 && (
            <>
              <button
                type="button"
                id="reimb-export-excel-btn"
                className="btn-outline"
                onClick={() => {
                  void exportFullReimbursementExcel(state, analytics, maskPhone).then(() =>
                    onNotify('已导出「报销与上下级汇总」3 工作表 Excel (.xlsx)'),
                  );
                }}
              >
                <FileSpreadsheet size={14} />
                <span>导出 Excel</span>
              </button>

              <button
                type="button"
                id="reimb-export-png-btn"
                className="btn-outline"
                disabled={exportingPng}
                onClick={() => void handleExportFullPng()}
              >
                <ImageIcon size={14} />
                <span>{exportingPng ? '生成中…' : '导出高清图'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            id="reimb-theme-toggle-btn"
            className="theme-toggle-btn"
            onClick={onToggleTheme}
          >
            <span className="theme-toggle-dot" aria-hidden="true" />
            <span>{theme === 'classic' ? '黑曜石高定' : '经典蓝白'}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      {loading ? (
        <div className="reimb-empty-card">
          <p>正在加载报销统计与上下级关系树…</p>
        </div>
      ) : state.entries.length === 0 ? (
        <section className="reimb-empty-card">
          <div className="reimb-empty-icon">
            <FileSpreadsheet size={32} />
          </div>
          <h2>还没有导入报销账单表格</h2>
          <p>
            上传后台导出的资金明细 Excel / CSV 后，系统会自动扫描全表构建多级上下级关系树，把「聚餐报销」与「餐费」合并为一类，并自动算清每个团队长与个人的报销明细。
          </p>
          <button
            type="button"
            id="reimb-empty-import-btn"
            className="btn-primary"
            onClick={() => setImportModalOpen(true)}
          >
            <Upload size={15} />
            <span>立即导入 Excel / CSV 表格</span>
          </button>
        </section>
      ) : (
        <div
          ref={exportCanvasRef}
          className="reimb-canvas"
          data-export-bg={theme === 'obsidian' ? '#101113' : '#ffffff'}
        >
          {/* Focused Single-Account Context Bar (shown when searching a phone / alias / userId) */}
          {activeFocusedNode && (
            <section
              className="reimb-focus-banner"
              id="reimb-focus-banner"
              aria-label="当前聚焦账号"
            >
              <div className="reimb-focus-main">
                <span className="reimb-focus-pill">单账号聚焦</span>
                <span
                  className={`reimb-level-tag level-${Math.min(activeFocusedNode.depth, 4)}`}
                >
                  {activeFocusedNode.depth === 0 ? '根节点' : `L${activeFocusedNode.depth}`}
                </span>

                {editingAlias?.source === 'focus' &&
                editingAlias.username === activeFocusedNode.username ? (
                  <div className="reimb-alias-editor is-focus hide-on-export">
                    <input
                      type="text"
                      className="reimb-alias-input"
                      value={aliasDraft}
                      placeholder="输入中文备注名（如 张总·1队）"
                      autoFocus
                      onChange={(e) => setAliasDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (isImeEnter(e)) {
                          e.preventDefault();
                          void commitAlias(activeFocusedNode.username);
                        } else if (e.key === 'Escape') {
                          e.stopPropagation();
                          setEditingAlias(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn-primary reimb-alias-save-btn"
                      disabled={savingAlias}
                      onClick={() => void commitAlias(activeFocusedNode.username)}
                    >
                      保存
                    </button>
                    {activeFocusedNode.alias && (
                      <button
                        type="button"
                        className="reimb-mini-btn is-danger"
                        disabled={savingAlias}
                        onClick={() => void commitAlias(activeFocusedNode.username, '')}
                      >
                        清空
                      </button>
                    )}
                    <button
                      type="button"
                      className="reimb-mini-btn"
                      onClick={() => setEditingAlias(null)}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <div className="reimb-focus-identity">
                    <strong className="tabular-nums">
                      {formatMemberDisplayName(
                        activeFocusedNode.username,
                        state.aliases,
                        maskPhone,
                      )}
                    </strong>
                    <button
                      type="button"
                      id="reimb-focus-edit-alias-btn"
                      className="reimb-mini-btn hide-on-export"
                      onClick={() =>
                        startEditAlias(
                          activeFocusedNode.username,
                          activeFocusedNode.alias,
                          'focus',
                        )
                      }
                    >
                      <Pencil size={11} />
                      <span>{activeFocusedNode.alias ? '改备注名' : '起中文名'}</span>
                    </button>
                  </div>
                )}

                {activeFocusedUplineChain.length > 1 && (
                  <div className="reimb-focus-chain tabular-nums">
                    {activeFocusedUplineChain.map((step, i) => (
                      <Fragment key={step.username}>
                        {i > 0 && <ChevronRight size={11} className="reimb-chain-arrow" />}
                        <span
                          className={
                            step.username === activeFocusedNode.username ? 'is-current' : ''
                          }
                        >
                          {formatMemberDisplayName(step.username, state.aliases, maskPhone)}
                        </span>
                      </Fragment>
                    ))}
                  </div>
                )}
              </div>

              <div className="reimb-focus-actions hide-on-export">
                <button
                  type="button"
                  id="reimb-focus-meal-detail-btn"
                  className="reimb-focus-action-btn is-meal"
                  onClick={() => openMemberDrawer(activeFocusedNode.username, 'self', true)}
                >
                  <Utensils size={12} />
                  <span>只看TA的餐费明细</span>
                </button>
                <button
                  type="button"
                  id="reimb-focus-open-drawer-btn"
                  className="reimb-focus-action-btn"
                  onClick={() => openMemberDrawer(activeFocusedNode.username, 'all', false)}
                >
                  <ReceiptText size={12} />
                  <span>打开完整对账抽屉</span>
                </button>
                <button
                  type="button"
                  id="reimb-focus-reset-btn"
                  className="reimb-focus-action-btn is-reset"
                  onClick={() => {
                    setSearchQuery('');
                    setFocusedOverrideUser(null);
                  }}
                >
                  <X size={12} />
                  <span>返回全盘汇总</span>
                </button>
              </div>

              {analytics.matchedAccounts.length > 1 && (
                <div className="reimb-focus-candidates hide-on-export tabular-nums">
                  <span className="reimb-focus-cand-label">
                    匹配到 {analytics.matchedAccounts.length} 个账号，点击切换：
                  </span>
                  {analytics.matchedAccounts.slice(0, 8).map((cand) => (
                    <button
                      key={cand.username}
                      type="button"
                      className={`reimb-focus-cand-pill ${
                        cand.username === activeFocusedNode.username ? 'active' : ''
                      }`}
                      onClick={() => setFocusedOverrideUser(cand.username)}
                    >
                      <span>
                        {formatMemberDisplayName(cand.username, state.aliases, maskPhone)}
                      </span>
                      <small>餐费 ¥{formatMoney(cand.selfMealTotalAlways)}</small>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 4 Linked Executive KPI Cards (auto-switches to Focused Account Meal-Priority View when searching an account) */}
          {activeFocusedNode ? (
            <section
              className="reimb-kpi-grid is-focused-mode tabular-nums"
              aria-label="当前搜索账号报销指标"
            >
              {/* Card 1: Personal Meal & Group Dining (Highest Priority) */}
              <div
                className="reimb-kpi-card is-meal is-meal-hero is-clickable"
                id="reimb-focus-kpi-self-meal"
                onClick={() => openMemberDrawer(activeFocusedNode.username, 'self', true)}
                title="点击查看该账号本人的全部餐费/聚餐明细"
              >
                <div className="reimb-kpi-head">
                  <span>本人餐费 / 聚餐报销（已合并）</span>
                  <Utensils size={15} />
                </div>
                <strong className="reimb-kpi-value">
                  ¥{formatMoney(activeFocusedNode.selfMealTotalAlways)}
                </strong>
                <span className="reimb-kpi-sub">
                  本人 {activeFocusedNode.selfMealCountAlways} 笔
                  {activeFocusedNode.selfMealReversalCountAlways > 0
                    ? ` · 已扣 ${activeFocusedNode.selfMealReversalCountAlways} 笔冲销`
                    : ''}
                  {!enabledCategories.includes('meal')
                    ? ' · 餐费未勾选（点击直达明细）'
                    : activeFocusedNode.selfAmount > 0
                      ? ` · 占本人报销 ${Math.round((activeFocusedNode.selfMealTotalAlways / activeFocusedNode.selfAmount) * 1000) / 10}%`
                      : ' · 点击查看本人餐费明细'}
                </span>
              </div>

              {/* Card 2: Team Meal (for leaders) OR Upline Chain (for leaf accounts) */}
              {activeFocusedNode.descendantCount > 0 ? (
                <div
                  className="reimb-kpi-card is-meal is-clickable"
                  id="reimb-focus-kpi-team-meal"
                  onClick={() => openMemberDrawer(activeFocusedNode.username, 'all', true)}
                  title="点击查看整条团队的全部餐费/聚餐明细"
                >
                  <div className="reimb-kpi-head">
                    <span>整条团队餐费 / 聚餐报销</span>
                    <Users size={15} />
                  </div>
                  <strong className="reimb-kpi-value">
                    ¥{formatMoney(activeFocusedNode.teamMealTotalAlways)}
                  </strong>
                  <span className="reimb-kpi-sub">
                    含下级 ¥
                    {formatMoney(
                      Math.round(
                        (activeFocusedNode.teamMealTotalAlways -
                          activeFocusedNode.selfMealTotalAlways) *
                          100,
                      ) / 100,
                    )}{' '}
                    · 共 {activeFocusedNode.teamMealCountAlways} 笔
                    {activeFocusedNode.teamMealReversalCountAlways > 0
                      ? `（已扣 ${activeFocusedNode.teamMealReversalCountAlways} 笔冲销）`
                      : ''}
                  </span>
                </div>
              ) : (
                <div
                  className={`reimb-kpi-card ${
                    activeFocusedNode.parentUsername ? 'is-clickable' : ''
                  }`}
                  id="reimb-focus-kpi-upline"
                  onClick={() => {
                    if (activeFocusedNode.parentUsername) {
                      openMemberDrawer(activeFocusedNode.parentUsername, 'all', false);
                    }
                  }}
                  title={
                    activeFocusedNode.parentUsername
                      ? '点击查看直属上级的团队报销详情'
                      : undefined
                  }
                >
                  <div className="reimb-kpi-head">
                    <span>直属上级与归属链</span>
                    <GitBranch size={15} />
                  </div>
                  <strong className="reimb-kpi-value reimb-kpi-leader">
                    {activeFocusedNode.parentUsername
                      ? formatMemberDisplayName(
                          activeFocusedNode.parentUsername,
                          state.aliases,
                          maskPhone,
                        )
                      : '顶级账号'}
                  </strong>
                  <span className="reimb-kpi-sub">
                    末端成员（无下级）· L{activeFocusedNode.depth} 层级
                    {activeFocusedNode.parentUsername ? ' · 点此查看上级团队' : ''}
                  </span>
                </div>
              )}

              {/* Card 3: Personal Total in Current Scope */}
              <div
                className="reimb-kpi-card is-primary is-clickable"
                id="reimb-focus-kpi-self-total"
                onClick={() => openMemberDrawer(activeFocusedNode.username, 'self', false)}
                title="点击查看该账号本人的全部报销明细"
              >
                <div className="reimb-kpi-head">
                  <span>本人当前口径报销净额</span>
                  <ReceiptText size={15} />
                </div>
                <strong className="reimb-kpi-value">
                  ¥{formatMoney(activeFocusedNode.selfAmount)}
                </strong>
                <span className="reimb-kpi-sub">
                  本人 {activeFocusedNode.selfCount} 笔有效报销
                  {activeFocusedNode.selfReversalCount > 0
                    ? ` · 含 ${activeFocusedNode.selfReversalCount} 笔冲销`
                    : ''}
                  {' · 点击查明细'}
                </span>
              </div>

              {/* Card 4: Full Team Rollup & Drawer Entry */}
              <div
                className="reimb-kpi-card is-clickable"
                id="reimb-focus-kpi-team-total"
                onClick={() => openMemberDrawer(activeFocusedNode.username, 'all', false)}
                title="点击打开该账号的完整上下级对账抽屉"
              >
                <div className="reimb-kpi-head">
                  <span>整条团队累计报销</span>
                  <Trophy size={15} />
                </div>
                <strong className="reimb-kpi-value">
                  ¥{formatMoney(activeFocusedNode.teamAmount)}
                </strong>
                <span className="reimb-kpi-sub">
                  整条线 {activeFocusedNode.descendantCount + 1} 人（直属{' '}
                  {activeFocusedNode.directChildCount} 人）· {activeFocusedNode.teamCount} 笔
                </span>
              </div>
            </section>
          ) : (
            <section className="reimb-kpi-grid tabular-nums" aria-label="报销统计核心指标">
              <div className="reimb-kpi-card is-primary">
                <div className="reimb-kpi-head">
                  <span>当前口径报销净总额</span>
                  <ReceiptText size={15} />
                </div>
                <strong className="reimb-kpi-value">
                  ¥{formatMoney(analytics.totalAmount)}
                </strong>
                <span className="reimb-kpi-sub">
                  共 {analytics.totalCount} 笔有效报销
                  {analytics.totalReversalCount > 0
                    ? ` · 已扣 ${analytics.totalReversalCount} 笔冲销 (¥${formatMoney(
                        Math.abs(analytics.totalReversalAmount),
                      )})`
                    : ''}
                </span>
              </div>

              <div className="reimb-kpi-card is-meal">
                <div className="reimb-kpi-head">
                  <span>餐费 / 聚餐报销（已合并）</span>
                  <Utensils size={15} />
                </div>
                <strong className="reimb-kpi-value">
                  ¥{formatMoney(analytics.mealAmount)}
                </strong>
                <span className="reimb-kpi-sub">
                  {analytics.mealCount} 笔 · 占当前口径 {analytics.mealSharePct}%
                </span>
              </div>

              <div className="reimb-kpi-card">
                <div className="reimb-kpi-head">
                  <span>涉及报销人数 / 团队树谱</span>
                  <Users size={15} />
                </div>
                <strong className="reimb-kpi-value">
                  {analytics.activeClaimantCount} / {analytics.totalMemberCount} 人
                </strong>
                <span className="reimb-kpi-sub">
                  自动识别最深 {analytics.maxDepth} 层上下级关系 · 共 {state.batches.length} 批账单
                </span>
              </div>

              <div
                className="reimb-kpi-card is-clickable"
                onClick={() => {
                  if (analytics.topLeader) {
                    openMemberDrawer(analytics.topLeader.username, 'all', false);
                  }
                }}
                title="点击查看该团队长整条线的报销对账详情"
              >
                <div className="reimb-kpi-head">
                  <span>整条团队报销 Top 1 团队长</span>
                  <Trophy size={15} />
                </div>
                <strong className="reimb-kpi-value reimb-kpi-leader">
                  {analytics.topLeader
                    ? formatMemberDisplayName(
                        analytics.topLeader.username,
                        state.aliases,
                        maskPhone,
                      )
                    : '—'}
                </strong>
                <span className="reimb-kpi-sub">
                  {analytics.topLeader
                    ? `整条线 ¥${formatMoney(analytics.topLeader.teamAmount)}（本人 ¥${formatMoney(
                        analytics.topLeader.selfAmount,
                      )} · ${analytics.topLeader.descendantCount + 1} 人）`
                    : '暂无数据'}
                </span>
              </div>
            </section>
          )}

          {/* Category Filter Pills & Control Strip */}
          <section className="reimb-filter-panel hide-on-export">
            <div className="reimb-cat-row tabular-nums">
              <button
                type="button"
                id="reimb-preset-all-btn"
                className={`reimb-cat-chip is-preset ${
                  !isOnlyMealMode &&
                  DEFAULT_EXPENSE_CATEGORIES.every((c) => enabledCategories.includes(c)) &&
                  enabledCategories.every((c) => DEFAULT_EXPENSE_CATEGORIES.includes(c))
                    ? 'active'
                    : ''
                }`}
                onClick={() => setEnabledCategories([...DEFAULT_EXPENSE_CATEGORIES])}
              >
                <Layers size={12} />
                <span>全部 5 类纯报销</span>
              </button>

              <button
                type="button"
                id="reimb-preset-meal-only-btn"
                className={`reimb-cat-chip is-preset ${isOnlyMealMode ? 'active' : ''}`}
                onClick={() => setEnabledCategories(['meal'])}
              >
                <Utensils size={12} />
                <span>只看餐费/聚餐</span>
              </button>

              <span className="reimb-cat-sep" aria-hidden="true" />

              {EXPENSE_PILL_IDS.map((cid) => {
                const item = analytics.categorySummaries[cid];
                if (cid === 'other' && item.count === 0 && item.reversalCount === 0) {
                  return null;
                }
                const meta = REIMBURSEMENT_CATEGORIES[cid];
                const checked = enabledCategories.includes(cid);
                return (
                  <button
                    key={cid}
                    type="button"
                    className={`reimb-cat-chip ${checked ? 'active' : ''}`}
                    onClick={() => toggleCategory(cid)}
                  >
                    <span className="reimb-dot" style={{ background: meta.color }} />
                    <span>{meta.shortLabel}</span>
                    <strong>¥{formatMoney(item.netAmount)}</strong>
                    <small>{item.count}笔</small>
                  </button>
                );
              })}

              <span className="reimb-cat-sep" aria-hidden="true" />

              {/* Optional comparison categories (not counted in default 5 pure-reimbursement total) */}
              {OPTIONAL_PILL_IDS.map((cid) => {
                const item = analytics.categorySummaries[cid];
                if (item.count === 0 && item.reversalCount === 0) return null;
                const meta = REIMBURSEMENT_CATEGORIES[cid];
                const checked = enabledCategories.includes(cid);
                return (
                  <button
                    key={cid}
                    type="button"
                    id={`reimb-toggle-${cid}-btn`}
                    className={`reimb-cat-chip is-extra ${checked ? 'active' : ''}`}
                    onClick={() => toggleCategory(cid)}
                    title="默认不计入 5 类纯报销总计，点击可临时勾入对照查看"
                  >
                    {cid === 'salary' || cid === 'bonus' ? (
                      <Award size={12} />
                    ) : (
                      <span className="reimb-dot" style={{ background: meta.color }} />
                    )}
                    <span>{meta.shortLabel}</span>
                    <strong>¥{formatMoney(item.netAmount)}</strong>
                    <small>{item.count}笔</small>
                  </button>
                );
              })}
            </div>

            <div className="reimb-controls-row">
              <div className="reimb-search-wrap">
                <Search size={14} />
                <input
                  type="text"
                  id="reimb-search-input"
                  className="reimb-search-input"
                  value={searchQuery}
                  placeholder="搜索手机号 / 中文备注名 / 上级账号 / 原始备注…"
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setFocusedOverrideUser(null);
                    setEntryVisibleLimit(120);
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="reimb-search-clear"
                    aria-label="清空搜索"
                    onClick={() => {
                      setSearchQuery('');
                      setFocusedOverrideUser(null);
                    }}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              {state.batches.length > 1 && (
                <select
                  aria-label="按导入批次筛选"
                  className="reimb-select"
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                >
                  <option value="all">全部导入批次（{state.batches.length} 批合并）</option>
                  {state.batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      仅看：{b.label}（{b.entriesAdded} 笔）
                    </option>
                  ))}
                </select>
              )}

              <label className="reimb-toggle-label">
                <input
                  type="checkbox"
                  id="reimb-deduct-reversals-chk"
                  checked={deductReversals}
                  onChange={(e) => setDeductReversals(e.target.checked)}
                />
                <span>自动扣除误发冲销（餐费彩金）</span>
              </label>

              {activeTab === 'tree' && (
                <label className="reimb-toggle-label">
                  <input
                    type="checkbox"
                    checked={onlyBranchesWithAmount}
                    onChange={(e) => setOnlyBranchesWithAmount(e.target.checked)}
                  />
                  <span>仅看有报销的分支</span>
                </label>
              )}

              <button
                type="button"
                id="reimb-mask-phone-btn"
                className={`reimb-mask-btn ${maskPhone ? 'active' : ''}`}
                onClick={() => setMaskPhone((v) => !v)}
                title="隐藏 11 位手机号中间 4 位（导出 PNG / Excel 同步生效）"
              >
                {maskPhone ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{maskPhone ? '已隐藏手机号中间4位' : '隐藏手机号中间4位'}</span>
              </button>
            </div>
          </section>

          {/* 3 Main Perspective Tabs */}
          <section className="reimb-main-card">
            <div className="reimb-tabs-bar">
              <div className="reimb-tabs-left" role="tablist" aria-label="报销统计视角">
                <button
                  type="button"
                  id="reimb-tab-tree"
                  role="tab"
                  aria-selected={activeTab === 'tree'}
                  className={`reimb-tab-btn ${activeTab === 'tree' ? 'active' : ''}`}
                  onClick={() => setActiveTab('tree')}
                >
                  <Network size={14} />
                  <span>上下级报销树谱</span>
                </button>
                <button
                  type="button"
                  id="reimb-tab-ranking"
                  role="tab"
                  aria-selected={activeTab === 'ranking'}
                  className={`reimb-tab-btn ${activeTab === 'ranking' ? 'active' : ''}`}
                  onClick={() => setActiveTab('ranking')}
                >
                  <Trophy size={14} />
                  <span>团队 / 个人排行榜</span>
                </button>
                <button
                  type="button"
                  id="reimb-tab-entries"
                  role="tab"
                  aria-selected={activeTab === 'entries'}
                  className={`reimb-tab-btn ${activeTab === 'entries' ? 'active' : ''}`}
                  onClick={() => setActiveTab('entries')}
                >
                  <List size={14} />
                  <span>逐笔报销明细（{analytics.filteredEntries.length}）</span>
                </button>
              </div>

              <div className="reimb-tabs-right hide-on-export">
                {activeTab === 'tree' && (
                  <>
                    <button
                      type="button"
                      className="reimb-mini-btn"
                      onClick={() => expandToDepth(1)}
                    >
                      只看一级团队长
                    </button>
                    <button
                      type="button"
                      className="reimb-mini-btn"
                      onClick={() => expandToDepth(2)}
                    >
                      展开至 L2
                    </button>
                    <button
                      type="button"
                      className="reimb-mini-btn"
                      onClick={() => expandToDepth(20)}
                    >
                      全部展开
                    </button>
                    <button
                      type="button"
                      className="reimb-mini-btn"
                      onClick={() => setExpandedNodes(new Set())}
                    >
                      全部折叠
                    </button>
                  </>
                )}

                {activeTab === 'ranking' && (
                  <div className="reimb-seg-mini">
                    <button
                      type="button"
                      className={rankingMode === 'team' ? 'active' : ''}
                      onClick={() => setRankingMode('team')}
                    >
                      按整条团队累计
                    </button>
                    <button
                      type="button"
                      className={rankingMode === 'personal' ? 'active' : ''}
                      onClick={() => setRankingMode('personal')}
                    >
                      按个人直接报销
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* TAB 1: Hierarchy Tree Table */}
            {activeTab === 'tree' && (
              <div className="reimb-table-wrap">
                <table className="reimb-table">
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', minWidth: 300 }}>
                        上下级成员账号 / 备注名（点行看详情 · 点编辑图标起中文名）
                      </th>
                      <th style={{ width: 92 }}>团队规模</th>
                      <th style={{ width: 155 }}>餐费 / 聚餐（团队·本人）</th>
                      <th style={{ width: 140 }}>本人直接报销</th>
                      <th style={{ width: 185 }}>整条团队累计报销</th>
                      <th style={{ textAlign: 'left', minWidth: 240 }}>主要报销构成</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.visibleRoots.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="reimb-empty-row">
                          当前筛选条件下没有匹配的上下级报销记录，请调整上方类别或搜索词。
                        </td>
                      </tr>
                    ) : (
                      renderTreeRows(analytics.visibleRoots)
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* TAB 2: Team & Personal Leaderboard */}
            {activeTab === 'ranking' && (
              <div className="reimb-table-wrap">
                <table className="reimb-table">
                  <thead>
                    <tr>
                      <th style={{ width: 62 }}>排名</th>
                      <th style={{ textAlign: 'left', minWidth: 235 }}>成员 / 备注名</th>
                      <th style={{ width: 72 }}>层级</th>
                      <th style={{ textAlign: 'left', width: 160 }}>直属上级</th>
                      <th style={{ width: 155 }}>餐费 / 聚餐</th>
                      <th style={{ width: 215 }}>
                        {rankingMode === 'team' ? '整条团队累计报销' : '个人直接报销'}
                      </th>
                      <th style={{ width: 135 }}>
                        {rankingMode === 'team' ? '本人直接报销' : '整条团队累计'}
                      </th>
                      <th style={{ width: 92 }}>线人数</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankingList.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="reimb-empty-row">
                          当前筛选条件下暂无排行数据。
                        </td>
                      </tr>
                    ) : (
                      rankingList.slice(0, 100).map((node, idx) => {
                        const primaryVal =
                          rankingMode === 'team' ? node.teamAmount : node.selfAmount;
                        const secondaryVal =
                          rankingMode === 'team' ? node.selfAmount : node.teamAmount;
                        const pct = Math.max(
                          3,
                          Math.min(100, (Math.max(0, primaryVal) / rankingMax) * 100),
                        );
                        const isEditingRank =
                          editingAlias?.source === 'ranking' &&
                          editingAlias.username === node.username;
                        return (
                          <tr
                            key={node.username}
                            className={`reimb-rank-row ${
                              searchQuery.trim() && node.directAccountMatch
                                ? 'is-search-hit'
                                : ''
                            }`}
                            onClick={() =>
                              openMemberDrawer(
                                node.username,
                                rankingMode === 'personal' ? 'self' : 'all',
                                false,
                              )
                            }
                          >
                            <td className="reimb-col-num tabular-nums">
                              <span
                                className={`reimb-rank-badge ${
                                  idx < 3 ? `top-${idx + 1}` : ''
                                }`}
                              >
                                {idx + 1}
                              </span>
                            </td>
                            <td style={{ textAlign: 'left' }}>
                              {isEditingRank ? (
                                <div
                                  className="reimb-alias-editor"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="text"
                                    className="reimb-alias-input"
                                    value={aliasDraft}
                                    placeholder="输入备注名（如 张总·1队）"
                                    autoFocus
                                    onChange={(e) => setAliasDraft(e.target.value)}
                                    onBlur={() => void commitAlias(node.username)}
                                    onKeyDown={(e) => {
                                      if (isImeEnter(e)) {
                                        e.preventDefault();
                                        void commitAlias(node.username);
                                      } else if (e.key === 'Escape') {
                                        e.stopPropagation();
                                        setEditingAlias(null);
                                      }
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="reimb-alias-ok"
                                    aria-label="保存备注名"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => void commitAlias(node.username)}
                                  >
                                    <Check size={12} />
                                  </button>
                                </div>
                              ) : (
                                <div className="reimb-member-name-wrap">
                                  {node.alias ? (
                                    <>
                                      <strong className="reimb-member-alias">{node.alias}</strong>
                                      <span className="reimb-member-phone tabular-nums">
                                        {formatMemberAccount(node.username, maskPhone)}
                                      </span>
                                    </>
                                  ) : (
                                    <strong className="reimb-member-phone-main tabular-nums">
                                      {formatMemberAccount(node.username, maskPhone)}
                                    </strong>
                                  )}
                                  <button
                                    type="button"
                                    className="reimb-alias-btn hide-on-export"
                                    title="给该账号起中文备注名（全员同步可见）"
                                    aria-label={`备注 ${node.username}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      startEditAlias(node.username, node.alias, 'ranking');
                                    }}
                                  >
                                    <Pencil size={11} />
                                  </button>
                                </div>
                              )}
                            </td>
                            <td className="reimb-col-num">
                              <span className={`reimb-level-tag level-${Math.min(node.depth, 4)}`}>
                                {node.depth === 0 ? '根' : `L${node.depth}`}
                              </span>
                            </td>
                            <td style={{ textAlign: 'left' }} className="tabular-nums">
                              <span className="reimb-parent-text">
                                {node.parentUsername
                                  ? formatMemberDisplayName(
                                      node.parentUsername,
                                      state.aliases,
                                      maskPhone,
                                    )
                                  : '顶级'}
                              </span>
                            </td>
                            <td className="reimb-col-num reimb-col-meal tabular-nums">
                              {rankingMode === 'team' ? (
                                node.teamMealAmount !== 0 || node.selfMealAmount !== 0 ? (
                                  <div className="reimb-money-cell">
                                    <span className="reimb-meal-val">
                                      ¥{formatMoney(node.teamMealAmount)}
                                    </span>
                                    {node.descendantCount > 0 ? (
                                      <small className="reimb-meal-self-sub">
                                        本人 ¥{formatMoney(node.selfMealAmount)}
                                      </small>
                                    ) : (
                                      <small>{node.selfMealCount} 笔</small>
                                    )}
                                  </div>
                                ) : (
                                  <span className="empty-dash">—</span>
                                )
                              ) : node.selfMealAmount !== 0 ? (
                                <div className="reimb-money-cell">
                                  <span className="reimb-meal-val">
                                    ¥{formatMoney(node.selfMealAmount)}
                                  </span>
                                  <small>{node.selfMealCount} 笔</small>
                                </div>
                              ) : (
                                <span className="empty-dash">—</span>
                              )}
                            </td>
                            <td className="reimb-col-team tabular-nums">
                              <div className="reimb-team-val-row">
                                <strong className="reimb-team-amount">
                                  ¥{formatMoney(primaryVal)}
                                </strong>
                                <small>
                                  {rankingMode === 'team' ? node.teamCount : node.selfCount} 笔
                                </small>
                              </div>
                              <div className="reimb-mini-track">
                                <div className="reimb-mini-fill" style={{ width: `${pct}%` }} />
                              </div>
                            </td>
                            <td className="reimb-col-num tabular-nums">
                              ¥{formatMoney(secondaryVal)}
                            </td>
                            <td className="reimb-col-num tabular-nums">
                              {node.descendantCount + 1} 人
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* TAB 3: Itemized Entries Table (with inline recategorization) */}
            {activeTab === 'entries' && (
              <div className="reimb-table-wrap">
                <table className="reimb-table">
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', minWidth: 180 }}>成员账号 / 备注名</th>
                      <th style={{ textAlign: 'left', minWidth: 160 }}>直属上级</th>
                      <th style={{ textAlign: 'left', minWidth: 170 }}>原始备注</th>
                      <th style={{ width: 175 }}>归并分类（可手动改）</th>
                      <th style={{ width: 125 }}>报销金额</th>
                      <th style={{ width: 170 }}>提现码 / 流水号</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.filteredEntries.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="reimb-empty-row">
                          当前筛选条件下没有报销明细记录。
                        </td>
                      </tr>
                    ) : (
                      analytics.filteredEntries
                        .slice(0, entryVisibleLimit)
                        .map((entry) => (
                          <tr
                            key={entry.id}
                            className={entry.isReversal ? 'reimb-row-reversal' : ''}
                          >
                            <td style={{ textAlign: 'left' }}>
                              <button
                                type="button"
                                className="reimb-user-link tabular-nums"
                                onClick={() => openMemberDrawer(entry.username, 'self', false)}
                              >
                                {formatMemberDisplayName(
                                  entry.username,
                                  state.aliases,
                                  maskPhone,
                                )}
                              </button>
                            </td>
                            <td style={{ textAlign: 'left' }} className="tabular-nums">
                              <span className="reimb-parent-text">
                                {entry.parentUsername
                                  ? formatMemberDisplayName(
                                      entry.parentUsername,
                                      state.aliases,
                                      maskPhone,
                                    )
                                  : '—'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'left' }}>
                              <span>{entry.rawRemark}</span>
                              {entry.isReversal && (
                                <span className="reimb-rev-badge">扣回冲销</span>
                              )}
                            </td>
                            <td>
                              <select
                                aria-label="修改单笔报销分类"
                                className="reimb-cat-select"
                                value={entry.category}
                                onChange={(e) =>
                                  void handleRecategorizeEntry(
                                    entry.id,
                                    e.target.value as ReimbursementCategoryId,
                                  )
                                }
                              >
                                {REIMBURSEMENT_CATEGORY_ORDER.map((cid) => (
                                  <option key={cid} value={cid}>
                                    {REIMBURSEMENT_CATEGORIES[cid].label}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td
                              className={`reimb-col-num tabular-nums ${
                                entry.amount < 0 ? 'is-neg' : 'is-pos'
                              }`}
                            >
                              <strong>
                                {entry.amount < 0 ? '-' : ''}¥
                                {formatMoney(Math.abs(entry.amount))}
                              </strong>
                            </td>
                            <td className="reimb-col-tx tabular-nums">
                              {entry.txCode || '—'}
                            </td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>

                {analytics.filteredEntries.length > entryVisibleLimit && (
                  <div className="reimb-load-more-bar hide-on-export">
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={() => setEntryVisibleLimit((n) => n + 200)}
                    >
                      加载更多（已显示 {entryVisibleLimit} / {analytics.filteredEntries.length}{' '}
                      笔）
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          <footer className="reimb-export-footer tabular-nums">
            <span>
              <strong>Allin 贵金属</strong> · 报销与上下级关系自动统计（餐费与聚餐报销已自动归为一类）
            </span>
            <span>
              当前净额 ¥{formatMoney(analytics.totalAmount)} · 共 {analytics.totalCount} 笔 · 树谱{' '}
              {analytics.totalMemberCount} 人
            </span>
          </footer>
        </div>
      )}

      {/* Member Detail & Team Reconciliation Slide-Over Drawer */}
      {selectedDetail && (
        <div
          className="reimb-drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="成员报销与上下级详情"
          onClick={() => {
            setEditingAlias(null);
            setSelectedUsername(null);
          }}
        >
          <aside
            className="reimb-drawer-panel"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="reimb-drawer-toolbar">
              <div className="reimb-drawer-actions">
                <button
                  type="button"
                  id="reimb-drawer-export-png-btn"
                  className="btn-outline"
                  disabled={exportingPng}
                  onClick={() => void handleExportMemberPng()}
                >
                  <Download size={13} />
                  <span>导出该团队对账图 (PNG)</span>
                </button>
                <button
                  type="button"
                  id="reimb-drawer-export-excel-btn"
                  className="btn-outline"
                  onClick={() => {
                    void exportMemberTeamReimbursementExcel(
                      state,
                      selectedDetail,
                      maskPhone,
                    ).then(() => onNotify('已导出该团队长整条线对账 Excel (.xlsx)'));
                  }}
                >
                  <FileSpreadsheet size={13} />
                  <span>导出团队 Excel</span>
                </button>
              </div>
              <button
                type="button"
                className="icon-close-btn"
                aria-label="关闭成员详情抽屉"
                onClick={() => {
                  setEditingAlias(null);
                  setSelectedUsername(null);
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div className="reimb-drawer-scroll">
              <div
                ref={memberExportRef}
                className="reimb-drawer-export-card"
                data-export-bg={theme === 'obsidian' ? '#14161a' : '#ffffff'}
              >
                <div className="reimb-drawer-hero">
                  <div className="reimb-drawer-title-row">
                    <span
                      className={`reimb-level-tag level-${Math.min(selectedDetail.node.depth, 4)}`}
                    >
                      {selectedDetail.node.depth === 0
                        ? '根节点'
                        : `L${selectedDetail.node.depth}`}
                    </span>
                    <h2>
                      {formatMemberDisplayName(
                        selectedDetail.node.username,
                        state.aliases,
                        maskPhone,
                      )}
                    </h2>
                    <button
                      type="button"
                      id="reimb-drawer-edit-alias-btn"
                      className="reimb-mini-btn hide-on-export"
                      onClick={() => {
                        if (
                          editingAlias?.source === 'drawer' &&
                          editingAlias.username === selectedDetail.node.username
                        ) {
                          setEditingAlias(null);
                        } else {
                          startEditAlias(
                            selectedDetail.node.username,
                            selectedDetail.node.alias,
                            'drawer',
                          );
                        }
                      }}
                    >
                      <Pencil size={11} />
                      <span>
                        {editingAlias?.source === 'drawer' &&
                        editingAlias.username === selectedDetail.node.username
                          ? '收起编辑'
                          : selectedDetail.node.alias
                            ? '改备注名'
                            : '起中文名'}
                      </span>
                    </button>
                  </div>

                  {editingAlias?.source === 'drawer' &&
                    editingAlias.username === selectedDetail.node.username && (
                      <div
                        className="reimb-alias-editor is-drawer hide-on-export"
                        id="reimb-drawer-alias-editor"
                        style={{ marginTop: 10 }}
                      >
                        <input
                          type="text"
                          id="reimb-drawer-alias-input"
                          className="reimb-alias-input"
                          value={aliasDraft}
                          placeholder="输入中文备注名（如 张总·1队）"
                          autoFocus
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setAliasDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (isImeEnter(e)) {
                              e.preventDefault();
                              void commitAlias(selectedDetail.node.username);
                            } else if (e.key === 'Escape') {
                              e.stopPropagation();
                              setEditingAlias(null);
                            }
                          }}
                        />
                        <button
                          type="button"
                          id="reimb-drawer-alias-save-btn"
                          className="btn-primary reimb-alias-save-btn"
                          disabled={savingAlias}
                          onClick={() => void commitAlias(selectedDetail.node.username)}
                        >
                          保存
                        </button>
                        {selectedDetail.node.alias && (
                          <button
                            type="button"
                            id="reimb-drawer-alias-clear-btn"
                            className="reimb-mini-btn is-danger"
                            disabled={savingAlias}
                            onClick={() => void commitAlias(selectedDetail.node.username, '')}
                          >
                            清空备注
                          </button>
                        )}
                        <button
                          type="button"
                          id="reimb-drawer-alias-cancel-btn"
                          className="reimb-mini-btn"
                          onClick={() => setEditingAlias(null)}
                        >
                          取消
                        </button>
                      </div>
                    )}

                  {/* Full Upline Breadcrumb Chain */}
                  <div className="reimb-chain-box">
                    <span className="reimb-chain-label">完整上下级归属链：</span>
                    <div className="reimb-chain-crumbs tabular-nums">
                      {selectedDetail.uplineChain.map((step, i) => (
                        <Fragment key={step.username}>
                          {i > 0 && <ChevronRight size={12} className="reimb-chain-arrow" />}
                          <button
                            type="button"
                            className={`reimb-crumb-btn ${
                              step.username === selectedDetail.node.username ? 'current' : ''
                            }`}
                            onClick={() => {
                              setEditingAlias(null);
                              setSelectedUsername(step.username);
                            }}
                          >
                            {formatMemberDisplayName(step.username, state.aliases, maskPhone)}
                          </button>
                        </Fragment>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 4 Team Summary Tiles (Meal & Group Dining FIRST with Self + Team dual visibility) */}
                <div className="reimb-drawer-kpis tabular-nums">
                  <div className="reimb-dkpi is-meal-tile">
                    <span>餐费 / 聚餐（已合并）</span>
                    <strong className="is-meal">
                      ¥
                      {formatMoney(
                        selectedDetail.node.descendantCount > 0
                          ? selectedDetail.node.teamMealTotalAlways
                          : selectedDetail.node.selfMealTotalAlways,
                      )}
                    </strong>
                    <small>
                      {selectedDetail.node.descendantCount > 0
                        ? `本人 ¥${formatMoney(selectedDetail.node.selfMealTotalAlways)} (${selectedDetail.node.selfMealCountAlways}笔) · 共 ${selectedDetail.node.teamMealCountAlways}笔`
                        : `本人 ${selectedDetail.node.selfMealCountAlways} 笔`}
                    </small>
                  </div>
                  <div className="reimb-dkpi">
                    <span>整条团队累计</span>
                    <strong className="is-accent">
                      ¥{formatMoney(selectedDetail.node.teamAmount)}
                    </strong>
                    <small>
                      {selectedDetail.node.teamCount} 笔
                      {selectedDetail.allTeamEntries.length > selectedDetail.node.teamCount
                        ? ` · 含 ${selectedDetail.allTeamEntries.length - selectedDetail.node.teamCount} 笔冲销`
                        : ''}
                    </small>
                  </div>
                  <div className="reimb-dkpi">
                    <span>本人直接报销</span>
                    <strong>¥{formatMoney(selectedDetail.node.selfAmount)}</strong>
                    <small>
                      {selectedDetail.node.selfCount} 笔
                      {selectedDetail.selfEntries.length > selectedDetail.node.selfCount
                        ? ` · 含 ${selectedDetail.selfEntries.length - selectedDetail.node.selfCount} 笔冲销`
                        : ''}
                    </small>
                  </div>
                  <div className="reimb-dkpi">
                    <span>整条线成员数</span>
                    <strong>{selectedDetail.node.descendantCount + 1} 人</strong>
                    <small>直属下级 {selectedDetail.node.directChildCount} 人</small>
                  </div>
                </div>

                {/* Team Category Breakdown Chips (Meal always sorted first) */}
                <div className="reimb-drawer-cats tabular-nums">
                  {(
                    Object.entries(selectedDetail.node.teamByCategory) as Array<
                      [ReimbursementCategoryId, number]
                    >
                  )
                    .filter(([, amt]) => amt !== 0)
                    .sort((a, b) => {
                      if (a[0] === 'meal') return -1;
                      if (b[0] === 'meal') return 1;
                      return Math.abs(b[1]) - Math.abs(a[1]);
                    })
                    .map(([cid, amt]) => (
                      <span key={cid} className="reimb-row-cat-tag">
                        <span
                          className="reimb-dot"
                          style={{ background: REIMBURSEMENT_CATEGORIES[cid].color }}
                        />
                        <span>{REIMBURSEMENT_CATEGORIES[cid].label}</span>
                        <strong>¥{formatMoney(amt)}</strong>
                      </span>
                    ))}
                </div>

                {/* Drawer Entry Filter Sub-tabs + Meal-Only Toggle */}
                <div className="reimb-drawer-tabs-row hide-on-export">
                  <div className="reimb-drawer-tabs">
                    <button
                      type="button"
                      className={drawerTab === 'all' ? 'active' : ''}
                      onClick={() => setDrawerTab('all')}
                    >
                      整条团队明细（{selectedDetail.allTeamEntries.length}）
                    </button>
                    <button
                      type="button"
                      className={drawerTab === 'self' ? 'active' : ''}
                      onClick={() => setDrawerTab('self')}
                    >
                      仅本人（{selectedDetail.selfEntries.length}）
                    </button>
                    <button
                      type="button"
                      className={drawerTab === 'downline' ? 'active' : ''}
                      onClick={() => setDrawerTab('downline')}
                    >
                      仅下级（{selectedDetail.downlineEntries.length}）
                    </button>
                  </div>

                  <button
                    type="button"
                    id="reimb-drawer-meal-only-btn"
                    className={`reimb-drawer-meal-toggle ${drawerOnlyMeal ? 'active' : ''}`}
                    onClick={() => {
                      const next = !drawerOnlyMeal;
                      setDrawerOnlyMeal(next);
                      if (next) {
                        setEnabledCategories((prev) =>
                          prev.includes('meal') ? prev : ['meal', ...prev],
                        );
                      }
                    }}
                  >
                    <Utensils size={12} />
                    <span>
                      {drawerOnlyMeal
                        ? `仅看餐费/聚餐（${drawerMealCount}）`
                        : `只看餐费/聚餐（${drawerMealCount}）`}
                    </span>
                  </button>
                </div>

                <div className="reimb-drawer-list">
                  {drawerEntries.length === 0 ? (
                    <div className="reimb-empty-row">该分组下暂无报销明细记录。</div>
                  ) : (
                    drawerEntries.map((entry) => (
                      <div
                        key={entry.id}
                        className={`reimb-drawer-entry ${entry.isReversal ? 'is-rev' : ''}`}
                      >
                        <div className="reimb-dentry-top">
                          <div className="reimb-dentry-who tabular-nums">
                            <span
                              className={`reimb-owner-pill ${
                                entry.username === selectedDetail.node.username
                                  ? 'self'
                                  : 'downline'
                              }`}
                            >
                              {entry.username === selectedDetail.node.username
                                ? '本人'
                                : '下级'}
                            </span>
                            <strong>
                              {formatMemberDisplayName(
                                entry.username,
                                state.aliases,
                                maskPhone,
                              )}
                            </strong>
                          </div>
                          <strong
                            className={`reimb-dentry-amt tabular-nums ${
                              entry.amount < 0 ? 'is-neg' : 'is-pos'
                            }`}
                          >
                            {entry.amount < 0 ? '-' : ''}¥
                            {formatMoney(Math.abs(entry.amount))}
                          </strong>
                        </div>

                        <div className="reimb-dentry-bottom">
                          <span className="reimb-dentry-remark">
                            {entry.rawRemark}
                            {entry.isReversal && (
                              <span className="reimb-rev-badge">扣回冲销</span>
                            )}
                          </span>
                          <select
                            aria-label="修改该笔记录分类"
                            className="reimb-cat-select compact hide-on-export"
                            value={entry.category}
                            onChange={(e) =>
                              void handleRecategorizeEntry(
                                entry.id,
                                e.target.value as ReimbursementCategoryId,
                              )
                            }
                          >
                            {REIMBURSEMENT_CATEGORY_ORDER.map((cid) => (
                              <option key={cid} value={cid}>
                                {REIMBURSEMENT_CATEGORIES[cid].shortLabel}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="reimb-export-footer tabular-nums" style={{ marginTop: 12 }}>
                  <span>
                    <strong>Allin 贵金属</strong> · 团队报销对账单
                  </span>
                  <span>
                    {formatMemberDisplayName(
                      selectedDetail.node.username,
                      state.aliases,
                      maskPhone,
                    )}{' '}
                    · 团队净报销 ¥{formatMoney(selectedDetail.node.teamAmount)}
                  </span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Import & Batch Management Modal */}
      {importModalOpen && (
        <ReimbursementImportModal
          batches={state.batches}
          existingDedupeKeys={existingDedupeKeys}
          onImport={handleImport}
          onDeleteBatch={handleDeleteBatch}
          onClearAll={handleClearAll}
          onClose={() => setImportModalOpen(false)}
        />
      )}
    </div>
  );
}
