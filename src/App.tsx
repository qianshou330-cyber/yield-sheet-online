import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeTierSheet } from '../shared/formula.ts';
import {
  TIER_ORDER,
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
  CLIENT_ID,
  encodeShareHash,
  subscribeEvents,
  type StorageMode,
} from './api/client.ts';
import { AddPlanModal } from './components/AddPlanModal.tsx';
import { ControlStrip } from './components/ControlStrip.tsx';
import { HistoryDrawer } from './components/HistoryDrawer.tsx';
import { ClientReportView } from './components/report/ClientReportView.tsx';
import { TopHeader } from './components/TopHeader.tsx';
import { YieldTable } from './components/YieldTable.tsx';
import { exportSheetToExcel, exportSheetToPng } from './utils/export.ts';

const ALIGN_PREF_KEY = 'yield_sheet_table_align_v1';

function readInitialAlign(): TableAlignMode {
  try {
    const saved = localStorage.getItem(ALIGN_PREF_KEY);
    if (saved === 'center' || saved === 'right') return saved;
  } catch {
    // ignore storage restrictions
  }
  return 'center';
}

export function App() {
  const [workbook, setWorkbook] = useState<WorkbookState | null>(null);
  const [storageMode, setStorageMode] = useState<StorageMode>('server');
  const [version, setVersion] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [onlineCount, setOnlineCount] = useState(1);
  const [connected, setConnected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'edit' | 'report'>('edit');
  const [activePlanId, setActivePlanId] = useState<string>('plan-12000');
  const [activeTierId, setActiveTierId] = useState<TierId>('regular');
  const [numberFormat, setNumberFormat] = useState<NumberFormatMode>('standard');
  const [tableAlign, setTableAlign] = useState<TableAlignMode>(readInitialAlign);
  const [compactRows, setCompactRows] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [addPlanOpen, setAddPlanOpen] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);

  const [undoStack, setUndoStack] = useState<WorkbookState[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [flashRow, setFlashRow] = useState<{
    rowId: string;
    kind: 'local' | 'remote';
    nonce: number;
  } | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3400);
  }, []);

  const applyServerSnapshot = useCallback((snap: WorkbookSnapshotResponse) => {
    setWorkbook(snap.workbook);
    setVersion(snap.version);
    setUpdatedAt(snap.updatedAt);
    setOnlineCount(snap.onlineCount);
    setActivePlanId((prev) =>
      snap.workbook.plans.some((p) => p.id === prev)
        ? prev
        : snap.workbook.plans[0]?.id ?? 'plan-12000',
    );
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getWorkbook()
      .then((snap) => {
        if (!active) return;
        setStorageMode(snap.mode);
        applyServerSnapshot(snap);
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
      onUpdate: (evt) => {
        if (!active) return;
        setWorkbook(evt.workbook);
        setVersion(evt.version);
        setUpdatedAt(evt.updatedAt);
        setActivePlanId((prev) =>
          evt.workbook.plans.some((p) => p.id === prev)
            ? prev
            : evt.workbook.plans[0]?.id ?? 'plan-12000',
        );

        if (evt.clientId !== CLIENT_ID) {
          if (evt.changedRowId) {
            setFlashRow({
              rowId: evt.changedRowId,
              kind: 'remote',
              nonce: Date.now(),
            });
          }
          showToast(`协作者实时更新：${evt.summary}`);
        }
      },
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [applyServerSnapshot, showToast]);

  const pushUndo = useCallback((prev: WorkbookState) => {
    setUndoStack((stack) => [...stack.slice(-19), structuredClone(prev)]);
  }, []);

  const runMutation = useCallback(
    async <T extends WorkbookSnapshotResponse>(
      requestFn: () => Promise<T>,
      flashRowId?: string,
      recordUndo = true,
    ): Promise<T | null> => {
      if (workbook && recordUndo) {
        pushUndo(workbook);
      }
      setSaving(true);
      try {
        const res = await requestFn();
        applyServerSnapshot(res);
        if (flashRowId) {
          setFlashRow({ rowId: flashRowId, kind: 'local', nonce: Date.now() });
        }
        return res;
      } catch (err) {
        showToast(err instanceof Error ? err.message : '保存失败，请重试');
        return null;
      } finally {
        setSaving(false);
      }
    },
    [workbook, pushUndo, applyServerSnapshot, showToast],
  );

  const activePlan = useMemo(() => {
    if (!workbook) return null;
    return workbook.plans.find((p) => p.id === activePlanId) ?? workbook.plans[0];
  }, [workbook, activePlanId]);

  const activeSheet = useMemo(() => {
    if (!workbook || !activePlan) return null;
    return computeTierSheet(workbook, activePlan.id, activeTierId);
  }, [workbook, activePlan, activeTierId]);

  const tierLatestPositions = useMemo<Record<TierId, number>>(() => {
    if (!workbook || !activePlan) {
      return { regular: 0, promoter: 0, partner: 0 };
    }
    const result = {} as Record<TierId, number>;
    for (const tierId of TIER_ORDER) {
      result[tierId] = computeTierSheet(workbook, activePlan.id, tierId).summary.latestPosition;
    }
    return result;
  }, [workbook, activePlan]);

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
      void runMutation(() => api.patchMarketRow(rowId, patch), rowId);
    },
    [runMutation],
  );

  const handleSaveRemark = useCallback(
    (
      rowId: string,
      patch: { openingAdjustment: number; closingAdjustment: number; remark: string },
    ) => {
      if (!activePlan) return;
      void runMutation(
        () =>
          api.patchPlan(activePlan.id, {
            tierId: activeTierId,
            rowId,
            ...patch,
          }),
        rowId,
      );
    },
    [activePlan, activeTierId, runMutation],
  );

  const handleUpdatePrincipal = useCallback(
    (nextPrincipal: number) => {
      if (!activePlan) return;
      void runMutation(() =>
        api.patchPlan(activePlan.id, { basePrincipal: nextPrincipal }),
      );
      showToast(`已更新初始本金为 ${nextPrincipal.toLocaleString('en-US')}，全表已自动复利重算`);
    },
    [activePlan, runMutation, showToast],
  );

  const handleTitleChange = useCallback(
    (nextTitle: string) => {
      if (!activePlan) return;
      void runMutation(() =>
        api.patchPlan(activePlan.id, {
          tierId: activeTierId,
          titleOverride: nextTitle,
        }),
      );
    },
    [activePlan, activeTierId, runMutation],
  );

  const handleCopyShareLink = useCallback(async () => {
    if (!workbook) return;
    try {
      let shareUrl = window.location.origin + window.location.pathname;
      if (storageMode === 'local') {
        const hash = await encodeShareHash(workbook);
        shareUrl += hash;
      }
      await navigator.clipboard.writeText(shareUrl);
      showToast(
        storageMode === 'server'
          ? '实时协作链接已复制，发给任何人打开即可共同编辑'
          : '已复制带完整数据的分享链接，对方打开即可同步您的最新编辑',
      );
    } catch {
      showToast('浏览器未授权剪贴板，请直接复制地址栏链接');
    }
  }, [workbook, storageMode, showToast]);

  const handleAddRow = useCallback(
    async (rowType: RowType) => {
      const res = await runMutation(() => api.addRow({ rowType }));
      if (res) {
        showToast(rowType === 'weekend' ? '已新增周末理财行' : '已新增交易日行');
      }
    },
    [runMutation, showToast],
  );

  const handleDeleteRow = useCallback(
    (rowId: string, dateLabel: string) => {
      if (!window.confirm(`确定删除「${dateLabel}」这一行吗？所有方案均会同步删除该日期（可在历史记录中恢复）。`)) {
        return;
      }
      void runMutation(() => api.deleteRow(rowId));
    },
    [runMutation],
  );

  const handleAddPlan = useCallback(
    async (payload: {
      name?: string;
      basePrincipal: number;
      autoLeverage2x: boolean;
      promoterReward: number;
      partnerReward: number;
    }) => {
      const res = await runMutation(() => api.addPlan(payload));
      if (res?.createdPlanId) {
        setActivePlanId(res.createdPlanId);
        showToast('已创建新本金方案并自动算出全部三档收益');
      }
    },
    [runMutation, showToast],
  );

  const handleDeletePlan = useCallback(
    (planId: string, planName: string) => {
      if (!window.confirm(`确定删除自定义方案「${planName}」吗？（可在历史记录中恢复）`)) {
        return;
      }
      void runMutation(() => api.deletePlan(planId));
    },
    [runMutation],
  );

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0) return;
    const prevSnapshot = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    await runMutation(
      () => api.putSnapshot(prevSnapshot, '撤销上一步操作'),
      undefined,
      false,
    );
    showToast('已撤销上一步操作');
  }, [undoStack, runMutation, showToast]);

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
    if (!window.confirm('确定恢复为初始 11 月 6 套预置数据吗？当前状态仍会保存在历史记录中可随时回滚。')) {
      return;
    }
    const res = await runMutation(() => api.resetWorkbook());
    if (res) {
      showToast('已恢复默认 11 月 6 套预置数据');
    }
  }, [runMutation, showToast]);

  const handleExportPng = useCallback(async () => {
    if (!cardRef.current || !activeSheet || !activePlan) return;
    setExportingPng(true);
    try {
      const fileBase = `${activePlan.name}-${activeSheet.meta.label}-${activeSheet.meta.sessionCount}期`;
      await exportSheetToPng(cardRef.current, fileBase);
      showToast('高清长图 (PNG) 已生成下载');
    } catch {
      showToast('导出图片失败，请稍后重试');
    } finally {
      setExportingPng(false);
    }
  }, [activeSheet, activePlan, showToast]);

  const handleExportExcel = useCallback(async () => {
    if (!activeSheet || !activePlan) return;
    const fileBase = `${activePlan.name}-${activeSheet.meta.label}-${activeSheet.meta.sessionCount}期`;
    await exportSheetToExcel(activeSheet, fileBase);
    showToast('Excel (.xlsx) 文件已导出');
  }, [activeSheet, activePlan, showToast]);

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

  if (loadError) {
    return (
      <div className="loading-screen">
        <p style={{ color: '#b91c1c', fontWeight: 600 }}>加载失败：{loadError}</p>
        <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
          重新加载
        </button>
      </div>
    );
  }

  if (!workbook || !activePlan || !activeSheet) {
    return (
      <div className="loading-screen">
        <p>正在加载在线协同收益表…</p>
      </div>
    );
  }

  if (viewMode === 'report') {
    return (
      <>
        <ClientReportView
          workbook={workbook}
          activePlan={activePlan}
          activeTierId={activeTierId}
          activeSheet={activeSheet}
          numberFormat={numberFormat}
          tableAlign={tableAlign}
          onToggleTableAlign={handleToggleTableAlign}
          onSelectPlan={setActivePlanId}
          onSelectTier={setActiveTierId}
          onBackToEdit={() => setViewMode('edit')}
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

  return (
    <main className="app-shell">
      <div className="sheet-card" ref={cardRef}>
        <TopHeader
          title={activeSheet.title}
          onTitleChange={handleTitleChange}
          storageMode={storageMode}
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
          roundingMode={workbook.roundingMode}
          onChangeRoundingMode={handleChangeRoundingMode}
          onOpenReportView={() => setViewMode('report')}
          onCopyShareLink={() => void handleCopyShareLink()}
          onOpenHistory={() => setHistoryOpen(true)}
          onExportPng={handleExportPng}
          onExportExcel={() => void handleExportExcel()}
          onResetSeed={handleResetSeed}
          exportingPng={exportingPng}
        />

        <ControlStrip
          plans={workbook.plans}
          activePlanId={activePlan.id}
          activeTierId={activeTierId}
          tierLatestPositions={tierLatestPositions}
          summary={activeSheet.summary}
          numberFormat={numberFormat}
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
        />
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
          onClose={() => setAddPlanOpen(false)}
          onCreate={handleAddPlan}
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
