import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { computeMonthTierSheet } from '../shared/formula.ts';
import { CURRENT_APP_VERSION, LATEST_RELEASE_NOTE } from '../shared/releaseNotes.ts';
import { getWorkbookMonths, normalizeWorkbook, resolveMonthSheet } from '../shared/seedData.ts';
import {
  TIER_ORDER,
  type MonthStartMode,
  type NumberFormatMode,
  type RoundingMode,
  type RowType,
  type TableAlignMode,
  type TierId,
  type WorkbookSnapshotResponse,
  type WorkbookState,
} from '../shared/types.ts';
import {
  api,
  clearShareHashFromUrl,
  CLIENT_ID,
  encodeShareHash,
  exportWorkbookToJsonFile,
  flushGitHubSyncNow,
  getLastLocalWriteError,
  hasPendingGitHubSync,
  isStaticGitHubPagesHost,
  parseBackupJsonText,
  resetStorageDetection,
  subscribeConnectionInfo,
  subscribeEvents,
  type StorageConnectionInfo,
} from './api/client.ts';
import { AddMonthModal } from './components/AddMonthModal.tsx';
import { AddPlanModal } from './components/AddPlanModal.tsx';
import { BatchPngExportModal } from './components/BatchPngExportModal.tsx';
import { CloudConfigModal } from './components/CloudConfigModal.tsx';
import { ControlStrip } from './components/ControlStrip.tsx';
import { HistoryDrawer } from './components/HistoryDrawer.tsx';
import { YieldMindmapView } from './components/mindmap/YieldMindmapView.tsx';
import { ReimbursementView } from './components/reimbursement/ReimbursementView.tsx';
import { ReleaseNotesModal } from './components/ReleaseNotesModal.tsx';
import { ClientReportView } from './components/report/ClientReportView.tsx';
import type { AppTheme } from './components/report/ReportDocument.tsx';
import { TopHeader } from './components/TopHeader.tsx';
import { YieldTable } from './components/YieldTable.tsx';
import { copyTextToClipboard } from './utils/clipboard.ts';
import { exportSheetToExcel, exportSheetToPng } from './utils/export.ts';
import {
  applyFontPreset,
  FONT_PRESET_OPTIONS,
  readInitialFontPreset,
  saveFontPreset,
  type FontPreset,
} from './utils/fonts.ts';

const ALIGN_PREF_KEY = 'yield_sheet_table_align_v1';
const ACTIVE_MONTH_PREF_KEY = 'yield_sheet_active_month_v1';
const HIDE_BLANK_EXPORT_PREF_KEY = 'yield_sheet_hide_blank_export_v1';
const SEEN_RELEASE_KEY = 'yield_sheet_seen_app_version_v1';
const THEME_PREF_KEY = 'yield_sheet_theme_v1';

interface UndoStackItem {
  snapshot: WorkbookState;
  baseVersion: number;
}

function readInitialTheme(): AppTheme {
  try {
    const saved = localStorage.getItem(THEME_PREF_KEY);
    if (saved === 'obsidian' || saved === 'classic') return saved;
  } catch {
    // ignore storage restrictions
  }
  return 'classic';
}

function readSeenReleaseVersion(): string {
  try {
    return localStorage.getItem(SEEN_RELEASE_KEY) || '';
  } catch {
    return '';
  }
}

function markReleaseSeen(appVersion: string): void {
  try {
    localStorage.setItem(SEEN_RELEASE_KEY, appVersion);
  } catch {
    // ignore storage restrictions
  }
}

function readInitialAlign(): TableAlignMode {
  try {
    const saved = localStorage.getItem(ALIGN_PREF_KEY);
    if (saved === 'center' || saved === 'right') return saved;
  } catch {
    // ignore storage restrictions
  }
  return 'center';
}

function readInitialActiveMonth(): string {
  try {
    return localStorage.getItem(ACTIVE_MONTH_PREF_KEY) || '';
  } catch {
    return '';
  }
}

function readInitialHideBlankExport(): boolean {
  try {
    const saved = localStorage.getItem(HIDE_BLANK_EXPORT_PREF_KEY);
    if (saved === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

export function App() {
  const [workbook, setWorkbook] = useState<WorkbookState | null>(null);
  const [connection, setConnection] = useState<StorageConnectionInfo>({
    mode: 'local',
    realtime: 'none',
    apiBase: '',
    storageLabel: 'detecting',
    localWriteError: null,
  });
  const [version, setVersion] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [onlineCount, setOnlineCount] = useState(1);
  const [connected, setConnected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connectionEpoch, setConnectionEpoch] = useState(0);

  const [theme, setTheme] = useState<AppTheme>(readInitialTheme);
  const [fontPreset, setFontPreset] = useState<FontPreset>(readInitialFontPreset);
  const [viewMode, setViewMode] = useState<'edit' | 'mindmap' | 'report' | 'reimbursement'>('edit');
  const [reimbursementSyncNonce, setReimbursementSyncNonce] = useState(0);
  const [activeMonthId, setActiveMonthId] = useState<string>(readInitialActiveMonth);
  const [activePlanId, setActivePlanId] = useState<string>('plan-12000');
  const [activeTierId, setActiveTierId] = useState<TierId>('regular');
  const [numberFormat, setNumberFormat] = useState<NumberFormatMode>('standard');
  const [tableAlign, setTableAlign] = useState<TableAlignMode>(readInitialAlign);
  const [compactRows, setCompactRows] = useState(false);
  const [hideBlankOnQuickExport, setHideBlankOnQuickExport] = useState<boolean>(
    readInitialHideBlankExport,
  );

  const [historyOpen, setHistoryOpen] = useState(false);
  const [addPlanOpen, setAddPlanOpen] = useState(false);
  const [addMonthOpen, setAddMonthOpen] = useState(false);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);
  const [tableBatchExportOpen, setTableBatchExportOpen] = useState(false);
  const [serverNewVersion, setServerNewVersion] = useState<string | null>(null);
  const [exportingPng, setExportingPng] = useState(false);

  const [undoStack, setUndoStack] = useState<UndoStackItem[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [flashRow, setFlashRow] = useState<{
    rowId: string;
    kind: 'local' | 'remote';
    nonce: number;
    scrollIntoView?: boolean;
  } | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const versionRef = useRef(0);
  const savingRef = useRef(false);
  const connectionModeRef = useRef(connection.mode);
  const readonlyWarnedRef = useRef(false);
  const refreshInFlightRef = useRef(false);
  const lastRefreshAtRef = useRef(0);
  const releaseCheckedRef = useRef(false);

  useEffect(() => {
    versionRef.current = version;
  }, [version]);

  useEffect(() => {
    savingRef.current = saving;
  }, [saving]);

  useEffect(() => {
    connectionModeRef.current = connection.mode;
  }, [connection.mode]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_PREF_KEY, theme);
    } catch {
      // ignore storage restrictions
    }
  }, [theme]);

  useEffect(() => {
    void applyFontPreset(fontPreset);
    saveFontPreset(fontPreset);
  }, [fontPreset]);

  useEffect(() => {
    if (viewMode === 'report' || viewMode === 'mindmap' || viewMode === 'reimbursement') {
      window.scrollTo({ top: 0 });
    }
  }, [viewMode]);

  useEffect(() => {
    return subscribeConnectionInfo((info) => {
      setConnection(info);
    });
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3600);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: AppTheme = prev === 'classic' ? 'obsidian' : 'classic';
      showToast(
        next === 'obsidian'
          ? '已切换至「黑曜石高定」皮肤（你的选择已记住，随时可切回经典蓝白）'
          : '已切回「经典深蓝白金」风格',
      );
      return next;
    });
  }, [showToast]);

  const handleChangeFontPreset = useCallback(
    (next: FontPreset) => {
      setFontPreset(next);
      const found = FONT_PRESET_OPTIONS.find((item) => item.id === next);
      showToast(`已切换字体为「${found?.label ?? next}」（页面与导出高清图均立即生效）`);
    },
    [showToast],
  );

  const handleTryObsidian = useCallback(() => {
    setTheme('obsidian');
    showToast('已为你开启「黑曜石高定」皮肤，顶部随时可一键切回经典蓝白');
  }, [showToast]);

  const handleSelectMonth = useCallback((monthId: string) => {
    setActiveMonthId(monthId);
    try {
      localStorage.setItem(ACTIVE_MONTH_PREF_KEY, monthId);
    } catch {
      // ignore
    }
  }, []);

  const handleJumpToPeakDay = useCallback(
    (tierId: TierId, rowId: string) => {
      setActiveTierId(tierId);
      setViewMode('edit');
      window.setTimeout(() => {
        setFlashRow({ rowId, kind: 'remote', nonce: Date.now(), scrollIntoView: true });
      }, 120);
      showToast('已从脑图定位到单日峰值所在行');
    },
    [showToast],
  );

  const handleJumpToNextMonth = useCallback(
    (nextMonthId: string | null) => {
      if (nextMonthId) {
        handleSelectMonth(nextMonthId);
        showToast('已切换至下月收益脑图');
      } else {
        setViewMode('edit');
        setAddMonthOpen(true);
        showToast('尚未创建下个月份，已为你打开「新增月份」窗口');
      }
    },
    [handleSelectMonth, showToast],
  );

  const handleCloseReleaseNotes = useCallback(() => {
    markReleaseSeen(CURRENT_APP_VERSION);
    setReleaseNotesOpen(false);
  }, []);

  const reconcileActiveSelection = useCallback((normalized: WorkbookState) => {
    const months = getWorkbookMonths(normalized);
    setActiveMonthId((prevMonthId) => {
      const resolvedMonth =
        prevMonthId && months.some((m) => m.id === prevMonthId)
          ? prevMonthId
          : normalized.defaultMonthId && months.some((m) => m.id === normalized.defaultMonthId)
            ? normalized.defaultMonthId
            : months[0].id;
      if (resolvedMonth !== prevMonthId) {
        try {
          localStorage.setItem(ACTIVE_MONTH_PREF_KEY, resolvedMonth);
        } catch {
          // ignore
        }
      }
      setActivePlanId((prevPlanId) => {
        const m = resolveMonthSheet(normalized, resolvedMonth);
        return m.plans.some((p) => p.id === prevPlanId)
          ? prevPlanId
          : m.plans[0]?.id ?? 'plan-12000';
      });
      return resolvedMonth;
    });
  }, []);

  const applyServerSnapshot = useCallback(
    (snap: WorkbookSnapshotResponse) => {
      const normalized = normalizeWorkbook(snap.workbook);
      setWorkbook(normalized);
      setVersion(snap.version);
      setUpdatedAt(snap.updatedAt);
      setOnlineCount(snap.onlineCount);
      reconcileActiveSelection(normalized);
    },
    [reconcileActiveSelection],
  );

  // Auto-open plain-language What's New modal once per release version after workbook loads
  useEffect(() => {
    if (!workbook || releaseCheckedRef.current) return;
    releaseCheckedRef.current = true;
    if (readSeenReleaseVersion() !== CURRENT_APP_VERSION) {
      const timer = window.setTimeout(() => {
        setReleaseNotesOpen(true);
      }, 350);
      return () => window.clearTimeout(timer);
    }
  }, [workbook]);

  // Load workbook & subscribe to live updates (re-runs whenever user updates cloud backend/GitHub settings)
  useEffect(() => {
    let active = true;
    setLoadError(null);

    const refreshFromCloudIfStale = async (force = false) => {
      if (hasPendingGitHubSync() || savingRef.current || refreshInFlightRef.current) return;
      const now = Date.now();
      if (!force && now - lastRefreshAtRef.current < 800) return;
      refreshInFlightRef.current = true;
      lastRefreshAtRef.current = now;
      try {
        const snap = await api.getWorkbook();
        if (!active) return;
        setConnection(snap.connection);
        if (snap.version !== versionRef.current) {
          applyServerSnapshot(snap);
        }
      } catch {
        // ignore transient refresh failure
      } finally {
        refreshInFlightRef.current = false;
      }
    };

    api
      .getWorkbook()
      .then((snap) => {
        if (!active) return;
        setConnection(snap.connection);
        applyServerSnapshot(snap);

        if (snap.pendingShareWorkbook) {
          clearShareHashFromUrl();
          const shouldImport = window.confirm(
            '检测到分享链接中包含一份表格快照数据，是否导入并覆盖当前数据？（原数据会自动保存在历史记录中，可随时一键回滚）',
          );
          if (shouldImport) {
            void api
              .putSnapshot(snap.pendingShareWorkbook, '从分享链接导入数据')
              .then((imported) => {
                if (!active) return;
                applyServerSnapshot(imported);
                showToast('已从分享链接导入表格数据');
              })
              .catch((err) => {
                showToast(err instanceof Error ? err.message : '导入分享数据失败');
              });
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : '加载表格失败');
      });

    const unsubscribe = subscribeEvents({
      onStatusChange: (isConnected) => {
        if (active) setConnected(isConnected);
      },
      onPresence: (evt) => {
        if (active) setOnlineCount(evt.onlineCount);
      },
      onReconnect: () => {
        if (active) void refreshFromCloudIfStale(true);
      },
      getCurrentVersion: () => versionRef.current,
      onNewAppVersion: (nextAppVersion) => {
        if (active) setServerNewVersion(nextAppVersion);
      },
      onReimbursementUpdate: (evt) => {
        if (!active) return;
        setReimbursementSyncNonce((n) => n + 1);
        if (evt.clientId !== CLIENT_ID && evt.summary) {
          showToast(`报销统计已同步：${evt.summary}`);
        }
      },
      onUpdate: (evt) => {
        if (!active) return;
        if (evt.version < versionRef.current) return;
        const normalized = normalizeWorkbook(evt.workbook);
        setWorkbook(normalized);
        setVersion(evt.version);
        setUpdatedAt(evt.updatedAt);
        reconcileActiveSelection(normalized);

        if (evt.clientId !== CLIENT_ID) {
          if (evt.changedRowId) {
            setFlashRow({
              rowId: evt.changedRowId,
              kind: 'remote',
              nonce: Date.now(),
            });
          }
          showToast(
            evt.clientId === 'github-remote'
              ? `已从 GitHub 云端同步最新版本：${evt.summary}`
              : `协作者实时更新：${evt.summary}`,
          );
        }
      },
    });

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshFromCloudIfStale();
      } else if (hasPendingGitHubSync()) {
        void flushGitHubSyncNow();
      }
    };

    const handleOnline = () => {
      if (!isStaticGitHubPagesHost() && connectionModeRef.current !== 'server') {
        resetStorageDetection();
        setConnectionEpoch((n) => n + 1);
        return;
      }
      void refreshFromCloudIfStale(true);
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLInputElement && activeEl.classList.contains('inline-input')) {
        activeEl.blur();
      }
      if (hasPendingGitHubSync()) {
        void flushGitHubSyncNow();
        e.preventDefault();
        e.returnValue = '';
        return;
      }
      if (savingRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [applyServerSnapshot, reconcileActiveSelection, showToast, connectionEpoch]);

  const pushUndo = useCallback((prev: WorkbookState, baseVersion: number) => {
    setUndoStack((stack) => [
      ...stack.slice(-19),
      { snapshot: structuredClone(prev), baseVersion },
    ]);
  }, []);

  const runMutation = useCallback(
    async <T extends WorkbookSnapshotResponse>(
      requestFn: () => Promise<T>,
      flashRowId?: string,
      recordUndo = true,
    ): Promise<T | null> => {
      const prevWb = workbook && recordUndo ? structuredClone(workbook) : null;
      setSaving(true);
      try {
        const res = await requestFn();
        if (prevWb && recordUndo) {
          pushUndo(prevWb, res.version);
        }
        applyServerSnapshot(res);
        setConnection((prev) => ({
          ...prev,
          localWriteError: prev.mode !== 'server' ? getLastLocalWriteError() : null,
        }));
        if (
          connection.mode === 'github' &&
          !connection.githubCanWrite &&
          !readonlyWarnedRef.current
        ) {
          readonlyWarnedRef.current = true;
          showToast(
            '当前未填 GitHub Token，修改暂存在本机；点击顶部状态栏填 1 次 Token 即可自动保存到 GitHub 仓库',
          );
        }
        if (flashRowId) {
          setFlashRow({ rowId: flashRowId, kind: 'local', nonce: Date.now() });
        }
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '保存失败，请重试';
        setConnection((prev) => ({
          ...prev,
          localWriteError: prev.mode !== 'server' ? getLastLocalWriteError() : prev.localWriteError,
        }));
        showToast(msg);
        return null;
      } finally {
        setSaving(false);
      }
    },
    [workbook, connection.mode, connection.githubCanWrite, pushUndo, applyServerSnapshot, showToast],
  );

  const months = useMemo(() => (workbook ? getWorkbookMonths(workbook) : []), [workbook]);

  const activeMonth = useMemo(() => {
    if (!workbook) return null;
    return resolveMonthSheet(workbook, activeMonthId || undefined);
  }, [workbook, activeMonthId]);

  const activePlan = useMemo(() => {
    if (!activeMonth) return null;
    return activeMonth.plans.find((p) => p.id === activePlanId) ?? activeMonth.plans[0];
  }, [activeMonth, activePlanId]);

  const activeSheet = useMemo(() => {
    if (!workbook || !activeMonth || !activePlan) return null;
    return computeMonthTierSheet(workbook, activeMonth.id, activePlan.id, activeTierId);
  }, [workbook, activeMonth, activePlan, activeTierId]);

  const tierLatestPositions = useMemo<Record<TierId, number>>(() => {
    if (!workbook || !activeMonth || !activePlan) {
      return { regular: 0, promoter: 0, partner: 0 };
    }
    const result = {} as Record<TierId, number>;
    for (const tierId of TIER_ORDER) {
      result[tierId] = computeMonthTierSheet(
        workbook,
        activeMonth.id,
        activePlan.id,
        tierId,
      ).summary.latestPosition;
    }
    return result;
  }, [workbook, activeMonth, activePlan]);

  const monthFilledCounts = useMemo<Record<string, { filled: number; total: number }>>(() => {
    if (!workbook) return {};
    const counts: Record<string, { filled: number; total: number }> = {};
    for (const m of months) {
      const firstPlan = m.plans[0];
      if (!firstPlan) {
        counts[m.id] = { filled: 0, total: m.marketRows.length };
      } else {
        const computed = computeMonthTierSheet(workbook, m.id, firstPlan.id, 'regular');
        counts[m.id] = {
          filled: computed.summary.filledDays,
          total: computed.summary.totalDays,
        };
      }
    }
    return counts;
  }, [workbook, months]);

  const hasMonthLeverageTemplate = useMemo(() => {
    if (!activeMonth || activeMonth.marketRows.length === 0) return false;
    const firstRowId = activeMonth.marketRows[0].id;
    return activeMonth.plans.some((plan) => {
      const regNote = plan.tiers.regular.rowNotes[firstRowId];
      return Boolean(regNote && (regNote.openingAdjustment ?? 0) > 0);
    });
  }, [activeMonth]);

  const handlePatchMarketRow = useCallback(
    (
      rowId: string,
      patch: {
        dateLabel?: string;
        rowType?: RowType;
        sessionIndex?: number;
        asset?: string;
        rate?: number | null;
        isLossComp?: boolean;
        weekendBonusRate?: number | null;
        weekendBonusLossComp?: boolean;
        weekendFinanceRate?: number | null;
      },
    ) => {
      if (!activeMonth) return;
      void runMutation(
        () => api.patchMarketRow(rowId, { ...patch, monthId: activeMonth.id }),
        rowId,
      );
    },
    [activeMonth, runMutation],
  );

  const handleSaveRemark = useCallback(
    (
      rowId: string,
      patch: { openingAdjustment: number; closingAdjustment: number; remark: string },
    ) => {
      if (!activeMonth || !activePlan) return;
      void runMutation(
        () =>
          api.patchPlan(activePlan.id, {
            monthId: activeMonth.id,
            tierId: activeTierId,
            rowId,
            ...patch,
          }),
        rowId,
      );
    },
    [activeMonth, activePlan, activeTierId, runMutation],
  );

  const handleUpdatePrincipal = useCallback(
    (nextPrincipal: number) => {
      if (!activeMonth || !activePlan) return;
      void runMutation(() =>
        api.patchPlan(activePlan.id, {
          monthId: activeMonth.id,
          basePrincipal: nextPrincipal,
        }),
      );
      showToast(
        `已更新 ${activeMonth.monthLabel} 初始本金为 ${nextPrincipal.toLocaleString('en-US')}，当月已自动复利重算`,
      );
    },
    [activeMonth, activePlan, runMutation, showToast],
  );

  const handleTitleChange = useCallback(
    (nextTitle: string) => {
      if (!activeMonth || !activePlan) return;
      void runMutation(() =>
        api.patchPlan(activePlan.id, {
          monthId: activeMonth.id,
          tierId: activeTierId,
          titleOverride: nextTitle,
        }),
      );
    },
    [activeMonth, activePlan, activeTierId, runMutation],
  );

  const handleCopyShareLink = useCallback(async () => {
    if (!workbook) return;
    try {
      let shareUrl = window.location.origin + window.location.pathname;
      if (connection.mode === 'server') {
        if (connection.apiBase && connection.apiBase !== window.location.origin) {
          shareUrl += `?api=${encodeURIComponent(connection.apiBase)}`;
        }
      } else if (connection.mode === 'github' && !connection.hasUnsyncedLocalEdits) {
        // Viewers automatically pull latest data/workbook.json directly from GitHub
      } else {
        const hash = await encodeShareHash(workbook);
        shareUrl += hash;
      }
      const copied = await copyTextToClipboard(shareUrl);
      if (!copied) {
        showToast('浏览器未授权剪贴板，请直接复制地址栏链接');
        return;
      }
      showToast(
        connection.mode === 'server'
          ? '实时协作链接已复制，发给任何人打开即可自动同步和共同编辑'
          : connection.mode === 'github' && !connection.hasUnsyncedLocalEdits
            ? '链接已复制，任何人打开都会自动拉取 GitHub 云端最新数据'
            : '已复制带完整数据的分享链接，对方打开即可导入同步',
      );
    } catch {
      showToast('浏览器未授权剪贴板，请直接复制地址栏链接');
    }
  }, [workbook, connection, showToast]);

  const handleAddRow = useCallback(
    async (rowType: RowType) => {
      if (!activeMonth) return;
      const res = await runMutation(() =>
        api.addRow({ monthId: activeMonth.id, rowType }),
      );
      if (res) {
        showToast(rowType === 'weekend' ? '已新增周末理财行' : '已新增交易日行');
      }
    },
    [activeMonth, runMutation, showToast],
  );

  const handleDeleteRow = useCallback(
    (rowId: string, dateLabel: string) => {
      if (!activeMonth) return;
      if (
        !window.confirm(
          `确定删除 ${activeMonth.monthLabel}「${dateLabel}」这一行吗？当月所有方案均会同步删除该日期（可在历史记录中恢复）。`,
        )
      ) {
        return;
      }
      void runMutation(() => api.deleteRow(rowId, activeMonth.id));
    },
    [activeMonth, runMutation],
  );

  const handleAddPlan = useCallback(
    async (payload: {
      name?: string;
      basePrincipal: number;
      autoLeverage2x: boolean;
      promoterReward: number;
      partnerReward: number;
    }) => {
      if (!activeMonth) return;
      const res = await runMutation(() =>
        api.addPlan({ ...payload, monthId: activeMonth.id }),
      );
      if (res?.createdPlanId) {
        setActivePlanId(res.createdPlanId);
        showToast(`已为 ${activeMonth.monthLabel} 创建新本金方案并算出全部三档收益`);
      }
    },
    [activeMonth, runMutation, showToast],
  );

  const handleDeletePlan = useCallback(
    (planId: string, planName: string) => {
      if (!activeMonth) return;
      if (
        !window.confirm(
          `确定删除 ${activeMonth.monthLabel} 自定义方案「${planName}」吗？（可在历史记录中恢复）`,
        )
      ) {
        return;
      }
      void runMutation(() => api.deletePlan(planId, activeMonth.id));
    },
    [activeMonth, runMutation],
  );

  const handleAddMonth = useCallback(
    async (payload: {
      year: number;
      month: number;
      monthLabel?: string;
      startMode: MonthStartMode;
      carryoverFromMonthId?: string;
      includeLeverage: boolean;
      copyPlansFromMonthId?: string;
    }) => {
      const res = await runMutation(() => api.addMonth(payload));
      if (res?.createdMonthId) {
        handleSelectMonth(res.createdMonthId);
        showToast(`已创建 ${payload.year}年${payload.month}月 独立表格，统计与截图已完全隔离`);
      }
    },
    [runMutation, handleSelectMonth, showToast],
  );

  const handleDeleteMonth = useCallback(
    (monthId: string, monthLabel: string) => {
      if (
        !window.confirm(
          `确定删除「${monthLabel}」整月表格吗？（可在历史记录中一键恢复）`,
        )
      ) {
        return;
      }
      void runMutation(() => api.deleteMonth(monthId));
    },
    [runMutation],
  );

  const handleToggleMonthLeverage = useCallback(
    (enabled: boolean) => {
      if (!activeMonth) return;
      const confirmMsg = enabled
        ? `确定为「${activeMonth.monthLabel}」所有方案应用首日 2 倍增配 + 第 6 天收回增配模板吗？`
        : `确定将「${activeMonth.monthLabel}」所有方案切换为纯本金独立起算（清空首日/第6天增配备注）吗？`;
      if (!window.confirm(confirmMsg)) return;
      void runMutation(() =>
        api.updateMonth(activeMonth.id, { includeLeverage: enabled }),
      ).then((res) => {
        if (res) {
          showToast(
            enabled
              ? `${activeMonth.monthLabel} 已切换为首日 2 倍增配模板`
              : `${activeMonth.monthLabel} 已切换为纯本金起算（无增配）`,
          );
        }
      });
    },
    [activeMonth, runMutation, showToast],
  );

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0) return;
    const target = undoStack[undoStack.length - 1];
    if (versionRef.current > target.baseVersion) {
      const proceed = window.confirm(
        `检测到其他设备在你上次修改后又更新了数据（当前 v${versionRef.current}，你撤销前为 v${target.baseVersion}）。继续撤销将会覆盖对方刚录好的改动（建议改用右上角「历史」精准恢复），确定仍要撤销吗？`,
      );
      if (!proceed) return;
    }
    setUndoStack((s) => s.slice(0, -1));
    const res = await runMutation(
      () => api.putSnapshot(target.snapshot, '撤销上一步操作'),
      undefined,
      false,
    );
    if (res) {
      showToast('已撤销上一步操作');
    }
  }, [undoStack, runMutation, showToast]);

  const hasAnyModalOpen =
    historyOpen ||
    addPlanOpen ||
    addMonthOpen ||
    cloudModalOpen ||
    releaseNotesOpen ||
    tableBatchExportOpen;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inFormField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (e.key === 'Escape' && !inFormField) {
        if (releaseNotesOpen) {
          markReleaseSeen(CURRENT_APP_VERSION);
          setReleaseNotesOpen(false);
        } else if (cloudModalOpen) {
          setCloudModalOpen(false);
        } else if (addMonthOpen) {
          setAddMonthOpen(false);
        } else if (addPlanOpen) {
          setAddPlanOpen(false);
        } else if (historyOpen) {
          setHistoryOpen(false);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        if (inFormField) return;
        if (viewMode !== 'edit' || hasAnyModalOpen) return;
        if (undoStack.length === 0) return;
        e.preventDefault();
        void handleUndo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleUndo,
    undoStack.length,
    viewMode,
    hasAnyModalOpen,
    releaseNotesOpen,
    cloudModalOpen,
    addMonthOpen,
    addPlanOpen,
    historyOpen,
  ]);

  const handleChangeRoundingMode = useCallback(
    (mode: RoundingMode) => {
      void runMutation(() => api.patchSettings({ roundingMode: mode }));
      showToast(mode === 'trunc' ? '已切换为向下截断（与原表一致）' : '已切换为标准四舍五入');
    },
    [runMutation, showToast],
  );

  const handleRestoreHistory = useCallback(
    async (historyId: number, targetVersion: number) => {
      const res = await runMutation(() => api.restoreHistory(historyId));
      if (res) {
        setHistoryOpen(false);
        showToast(`已回滚至版本 v${targetVersion}`);
      }
    },
    [runMutation, showToast],
  );

  const handleResetSeed = useCallback(async () => {
    if (
      !window.confirm(
        '确定恢复为初始 11 月与 12 月预置数据吗？当前状态仍会保存在历史记录中可随时回滚。',
      )
    ) {
      return;
    }
    const res = await runMutation(() => api.resetWorkbook());
    if (res) {
      showToast('已恢复默认 11 月与 12 月预置数据');
    }
  }, [runMutation, showToast]);

  const handleExportPng = useCallback(async () => {
    if (!cardRef.current || !activeSheet || !activePlan || !activeMonth) return;
    setExportingPng(true);
    try {
      const fileBase = `${activeMonth.monthLabel}-${activePlan.name}-${activeSheet.meta.label}${activeSheet.meta.sessionCount}期-收益明细表`;
      await exportSheetToPng(cardRef.current, fileBase, {
        hideBlankRows: hideBlankOnQuickExport,
        backgroundColor: theme === 'obsidian' ? '#101113' : '#ffffff',
      });
      showToast(
        hideBlankOnQuickExport && activeSheet.summary.filledDays > 0
          ? `${activeMonth.monthLabel} 高清表格长图已生成（已自动隐藏未录入空行）`
          : `${activeMonth.monthLabel} 高清表格长图 (PNG) 已生成下载`,
      );
    } catch {
      showToast('导出图片失败，请稍后重试');
    } finally {
      setExportingPng(false);
    }
  }, [activeSheet, activePlan, activeMonth, hideBlankOnQuickExport, theme, showToast]);

  const handleExportExcel = useCallback(async () => {
    if (!activeSheet || !activePlan || !activeMonth) return;
    const fileBase = `${activeMonth.monthLabel}-${activePlan.name}-${activeSheet.meta.label}-${activeSheet.meta.sessionCount}期`;
    await exportSheetToExcel(activeSheet, fileBase);
    showToast(`${activeMonth.monthLabel} Excel (.xlsx) 文件已导出`);
  }, [activeSheet, activePlan, activeMonth, showToast]);

  const handleExportBackupJson = useCallback(() => {
    if (!workbook) return;
    const dateTag = new Date().toISOString().slice(0, 10);
    exportWorkbookToJsonFile(workbook, `贵金属收益表全量备份-${dateTag}`);
    showToast('已导出全量 JSON 数据备份文件（包含全部月份与自定义方案）');
  }, [workbook, showToast]);

  const handleImportBackupJson = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = parseBackupJsonText(String(reader.result || ''));
          if (
            !window.confirm(
              `确认从「${file.name}」恢复数据吗？当前数据会保留在历史记录中可随时回滚。`,
            )
          ) {
            return;
          }
          void runMutation(() => api.putSnapshot(parsed, `导入备份 ${file.name}`)).then((res) => {
            if (res) {
              showToast(`已从 ${file.name} 恢复全部月份数据`);
            }
          });
        } catch (err) {
          showToast(err instanceof Error ? err.message : '备份文件解析失败');
        }
      };
      reader.readAsText(file);
    },
    [runMutation, showToast],
  );

  const handleToggleTableAlign = useCallback(() => {
    setTableAlign((prev) => {
      const next: TableAlignMode = prev === 'center' ? 'right' : 'center';
      try {
        localStorage.setItem(ALIGN_PREF_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleToggleHideBlankOnQuickExport = useCallback(() => {
    setHideBlankOnQuickExport((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HIDE_BLANK_EXPORT_PREF_KEY, String(next));
      } catch {
        // ignore
      }
      showToast(
        next
          ? '快速截图已开启：自动隐藏当月未录入空行，图片更紧凑'
          : '快速截图已关闭空行隐藏：将导出当月全部日期行',
      );
      return next;
    });
  }, [showToast]);

  const handleInvalidRateInput = useCallback(
    (raw: string) => {
      showToast(`无法识别涨幅「${raw}」，请输入数字如 0.76 或 亏损补0.5%`);
    },
    [showToast],
  );

  if (loadError) {
    return (
      <div className="loading-screen">
        <p style={{ color: '#b91c1c', fontWeight: 600 }}>{loadError}</p>
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            resetStorageDetection();
            setConnectionEpoch((n) => n + 1);
          }}
        >
          立即重试连接
        </button>
      </div>
    );
  }

  if (!workbook || !activeMonth || !activePlan || !activeSheet) {
    return (
      <div className="loading-screen">
        <p>正在连接服务器并加载最新收益表…</p>
      </div>
    );
  }

  if (viewMode === 'mindmap') {
    return (
      <>
        <YieldMindmapView
          workbook={workbook}
          months={months}
          activeMonth={activeMonth}
          activePlan={activePlan}
          activeTierId={activeTierId}
          numberFormat={numberFormat}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSelectMonth={handleSelectMonth}
          onSelectPlan={setActivePlanId}
          onSelectTier={setActiveTierId}
          onSwitchView={setViewMode}
          onJumpToPeakDay={handleJumpToPeakDay}
          onJumpToNextMonth={handleJumpToNextMonth}
          onNotify={showToast}
        />
        {toast && (
          <div className="toast-banner" role="status" aria-live="polite">
            <span className="toast-dot" />
            <span>{toast}</span>
          </div>
        )}
      </>
    );
  }

  if (viewMode === 'reimbursement') {
    return (
      <>
        <ReimbursementView
          connection={connection}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSwitchView={setViewMode}
          onNotify={showToast}
          remoteSyncNonce={reimbursementSyncNonce}
        />
        {toast && (
          <div className="toast-banner" role="status" aria-live="polite">
            <span className="toast-dot" />
            <span>{toast}</span>
          </div>
        )}
      </>
    );
  }

  if (viewMode === 'report') {
    return (
      <>
        <ClientReportView
          workbook={workbook}
          months={months}
          activeMonth={activeMonth}
          activePlan={activePlan}
          activeTierId={activeTierId}
          activeSheet={activeSheet}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          numberFormat={numberFormat}
          tableAlign={tableAlign}
          onToggleTableAlign={handleToggleTableAlign}
          onSelectMonth={handleSelectMonth}
          onSelectPlan={setActivePlanId}
          onSelectTier={setActiveTierId}
          onBackToEdit={() => setViewMode('edit')}
          onOpenMindmapView={() => setViewMode('mindmap')}
          onOpenReimbursementView={() => setViewMode('reimbursement')}
          onNotify={showToast}
        />
        {toast && (
          <div className="toast-banner" role="status" aria-live="polite">
            <span className="toast-dot" />
            <span>{toast}</span>
          </div>
        )}
      </>
    );
  }

  const firstDateLabel = activeMonth.marketRows[0]?.dateLabel || `${activeMonth.month}月1日`;
  const sixthDateLabel = activeMonth.marketRows[5]?.dateLabel || `${activeMonth.month}月6日`;
  const lastFilledRow = [...activeSheet.rows].reverse().find((r) => r.hasAnyData);
  const tableCutoffLabel = lastFilledRow
    ? `${activeMonth.year}年${lastFilledRow.dateLabel}`
    : `${activeMonth.year}年${activeMonth.month}月`;

  return (
    <main className="app-shell">
      <div
        className="sheet-card"
        ref={cardRef}
        data-export-bg={theme === 'obsidian' ? '#101113' : '#ffffff'}
      >
        {serverNewVersion && (
          <div className="update-available-banner hide-on-export" role="status">
            <span className="update-available-left">
              <Sparkles size={15} color="#f6d98c" />
              <span>系统刚刚发布了新版本，刷新页面即可使用新功能并查看更新说明（所有数据均已安全保留）。</span>
            </span>
            <button
              type="button"
              className="update-available-btn"
              onClick={() => window.location.reload()}
            >
              立即刷新体验
            </button>
          </div>
        )}

        <TopHeader
          title={activeSheet.title}
          tierShortLabel={activeSheet.meta.shortLabel}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          fontPreset={fontPreset}
          onChangeFontPreset={handleChangeFontPreset}
          onTitleChange={handleTitleChange}
          connection={connection}
          connected={connected}
          saving={saving}
          onlineCount={onlineCount}
          version={version}
          updatedAt={updatedAt}
          canUndo={undoStack.length > 0}
          onUndo={handleUndo}
          numberFormat={numberFormat}
          onToggleNumberFormat={() =>
            setNumberFormat((m) => (m === 'standard' ? 'compact' : 'standard'))
          }
          tableAlign={tableAlign}
          onToggleTableAlign={handleToggleTableAlign}
          compactRows={compactRows}
          onToggleCompactRows={() => setCompactRows((c) => !c)}
          hideBlankOnQuickExport={hideBlankOnQuickExport}
          onToggleHideBlankOnQuickExport={handleToggleHideBlankOnQuickExport}
          roundingMode={workbook.roundingMode}
          onChangeRoundingMode={handleChangeRoundingMode}
          onOpenMindmapView={() => setViewMode('mindmap')}
          onOpenReportView={() => setViewMode('report')}
          onOpenReimbursementView={() => setViewMode('reimbursement')}
          onOpenCloudConfig={() => setCloudModalOpen(true)}
          onOpenReleaseNotes={() => setReleaseNotesOpen(true)}
          latestReleaseVersion={LATEST_RELEASE_NOTE.version}
          onCopyShareLink={() => void handleCopyShareLink()}
          onOpenHistory={() => setHistoryOpen(true)}
          onExportPng={() => setTableBatchExportOpen(true)}
          onExportExcel={() => void handleExportExcel()}
          onExportBackupJson={handleExportBackupJson}
          onImportBackupJson={handleImportBackupJson}
          onResetSeed={handleResetSeed}
          exportingPng={exportingPng}
        />

        <ControlStrip
          months={months}
          activeMonth={activeMonth}
          monthFilledCounts={monthFilledCounts}
          plans={activeMonth.plans}
          activePlanId={activePlan.id}
          activeTierId={activeTierId}
          tierLatestPositions={tierLatestPositions}
          summary={activeSheet.summary}
          numberFormat={numberFormat}
          hasMonthLeverageTemplate={hasMonthLeverageTemplate}
          onSelectMonth={handleSelectMonth}
          onOpenAddMonth={() => setAddMonthOpen(true)}
          onDeleteMonth={handleDeleteMonth}
          onToggleMonthLeverage={handleToggleMonthLeverage}
          onSelectPlan={setActivePlanId}
          onSelectTier={setActiveTierId}
          onOpenAddPlan={() => setAddPlanOpen(true)}
          onDeletePlan={handleDeletePlan}
          onUpdatePrincipal={handleUpdatePrincipal}
        />

        <YieldTable
          sheet={activeSheet}
          planName={activePlan.name}
          numberFormat={numberFormat}
          tableAlign={tableAlign}
          compactRows={compactRows}
          flashRow={flashRow}
          onPatchMarketRow={handlePatchMarketRow}
          onSaveRemark={handleSaveRemark}
          onAddRow={handleAddRow}
          onDeleteRow={handleDeleteRow}
          onInvalidInput={handleInvalidRateInput}
        />

        <div className="sheet-export-brand-footer tabular-nums">
          <span>
            <strong>Allin 贵金属</strong> · 数据截至 {tableCutoffLabel}
          </span>
          <span>
            {activeMonth.monthLabel} · {activePlan.name} · {activeSheet.meta.shortLabel}
          </span>
        </div>
      </div>

      {historyOpen && (
        <HistoryDrawer
          currentVersion={version}
          onClose={() => setHistoryOpen(false)}
          onRestore={handleRestoreHistory}
        />
      )}

      {addPlanOpen && (
        <AddPlanModal
          monthLabel={activeMonth.monthLabel}
          firstDateLabel={firstDateLabel}
          sixthDateLabel={sixthDateLabel}
          onClose={() => setAddPlanOpen(false)}
          onCreate={handleAddPlan}
        />
      )}

      {addMonthOpen && (
        <AddMonthModal
          existingMonths={months}
          activeMonthId={activeMonth.id}
          onClose={() => setAddMonthOpen(false)}
          onCreate={handleAddMonth}
        />
      )}

      {cloudModalOpen && (
        <CloudConfigModal
          connection={connection}
          onClose={() => setCloudModalOpen(false)}
          onConnected={() => {
            setConnectionEpoch((n) => n + 1);
            showToast('已更新服务器连接，正在拉取最新数据…');
          }}
          onNotify={showToast}
        />
      )}

      {tableBatchExportOpen && (
        <BatchPngExportModal
          workbook={workbook}
          months={months}
          activeMonth={activeMonth}
          activePlan={activePlan}
          activeTierId={activeTierId}
          source="table"
          theme={theme}
          numberFormat={numberFormat}
          tableAlign={tableAlign}
          compactRows={compactRows}
          hideBlankRows={hideBlankOnQuickExport}
          onExportSingle={handleExportPng}
          onClose={() => setTableBatchExportOpen(false)}
          onNotify={showToast}
        />
      )}

      {releaseNotesOpen && (
        <ReleaseNotesModal
          theme={theme}
          onTryObsidian={handleTryObsidian}
          onClose={handleCloseReleaseNotes}
        />
      )}

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          <span className="toast-dot" />
          <span>{toast}</span>
        </div>
      )}
    </main>
  );
}

export default App;
