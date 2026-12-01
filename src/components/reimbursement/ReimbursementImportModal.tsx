import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  History,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { RawTableParseResult } from '../../../shared/reimbursement.ts';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  REIMBURSEMENT_CATEGORIES,
  REIMBURSEMENT_CATEGORY_ORDER,
  type ParsedReimbursementImportPayload,
  type ReimbursementCategoryId,
  type ReimbursementImportBatch,
  type ReimbursementImportMode,
} from '../../../shared/reimbursementTypes.ts';
import { formatDateTimeShort, formatMoney } from '../../utils/format.ts';
import { parseReimbursementExcelFile } from '../../utils/reimbursementExcel.ts';

interface ReimbursementImportModalProps {
  batches: ReimbursementImportBatch[];
  existingDedupeKeys: Set<string>;
  onImport: (
    payload: ParsedReimbursementImportPayload,
    mode: ReimbursementImportMode,
  ) => Promise<void>;
  onDeleteBatch: (batchId: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  onClose: () => void;
}

export function ReimbursementImportModal({
  batches,
  existingDedupeKeys,
  onImport,
  onDeleteBatch,
  onClearAll,
  onClose,
}: ReimbursementImportModalProps) {
  const [parsing, setParsing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<RawTableParseResult | null>(null);
  const [batchLabel, setBatchLabel] = useState('');
  const [importMode, setImportMode] = useState<ReimbursementImportMode>('merge');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [submitting, onClose]);

  const handleFile = async (file: File) => {
    setParsing(true);
    setParseError(null);
    try {
      const result = await parseReimbursementExcelFile(file);
      setParsed(result);
      setBatchLabel(result.payload.batchLabel);
    } catch (err) {
      setParsed(null);
      setParseError(err instanceof Error ? err.message : '解析表格失败，请检查文件格式');
    } finally {
      setParsing(false);
    }
  };

  const previewSummary = useMemo(() => {
    if (!parsed) return null;
    const defaultSet = new Set<ReimbursementCategoryId>(DEFAULT_EXPENSE_CATEGORIES);
    const catTotals = new Map<
      ReimbursementCategoryId,
      { count: number; revCount: number; net: number }
    >();

    let newEntries = 0;
    let dupEntries = 0;
    let expenseNet = 0;
    let expenseCount = 0;
    let reversalCount = 0;
    let bonusCount = 0;

    for (const entry of parsed.payload.entries) {
      const isDup = importMode === 'merge' && existingDedupeKeys.has(entry.dedupeKey);
      if (isDup) {
        dupEntries += 1;
      } else {
        newEntries += 1;
      }

      if (entry.category === 'bonus') {
        bonusCount += 1;
      }
      if (defaultSet.has(entry.category)) {
        expenseNet += entry.amount;
        if (entry.isReversal) reversalCount += 1;
        else expenseCount += 1;
      }

      const b = catTotals.get(entry.category) || { count: 0, revCount: 0, net: 0 };
      if (entry.isReversal) b.revCount += 1;
      else b.count += 1;
      b.net += entry.amount;
      catTotals.set(entry.category, b);
    }

    const categories = REIMBURSEMENT_CATEGORY_ORDER.filter((id) => catTotals.has(id)).map(
      (id) => ({
        id,
        meta: REIMBURSEMENT_CATEGORIES[id],
        ...catTotals.get(id)!,
      }),
    );

    return {
      totalRows: parsed.payload.totalRowsScanned,
      memberCount: Object.keys(parsed.payload.members).length,
      newEntries,
      dupEntries,
      expenseNet,
      expenseCount,
      reversalCount,
      bonusCount,
      categories,
    };
  }, [parsed, importMode, existingDedupeKeys]);

  const handleConfirmImport = async () => {
    if (!parsed || submitting) return;
    setSubmitting(true);
    try {
      await onImport(
        {
          ...parsed.payload,
          batchLabel: batchLabel.trim() || parsed.payload.batchLabel,
        },
        importMode,
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reimb-import-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="modal-card modal-card-wide reimb-import-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="reimb-import-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileSpreadsheet size={16} />
            <span>导入报销与上下级账单（Excel / CSV 自动识别）</span>
          </h2>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="关闭导入弹窗"
            disabled={submitting}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <input
            ref={fileInputRef}
            id="reimb-file-input"
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void handleFile(file);
              }
              e.target.value = '';
            }}
          />

          {/* Drop Zone */}
          <div
            className={`reimb-dropzone ${dragOver ? 'drag-over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) {
                void handleFile(file);
              }
            }}
            onClick={() => fileInputRef.current?.click()}
          >
            {parsing ? (
              <>
                <Loader2 size={26} className="spin-icon" />
                <strong>正在高速解析表格与上下级关系树…</strong>
                <span>支持 2 万行以上账单，自动合并「聚餐报销 + 餐费」</span>
              </>
            ) : (
              <>
                <Upload size={24} />
                <strong>点击选择文件，或直接将 Excel / CSV 拖拽到这里</strong>
                <span>
                  自动识别列头（备注 / 提现码 / 用户名 / 提现金额 / 所属上级 / 代理线），自动过滤配资与买单交易流水
                </span>
              </>
            )}
          </div>

          {parseError && <div className="reimb-error-banner">{parseError}</div>}

          {/* Smart Recognition Preview */}
          {parsed && previewSummary && (
            <div className="reimb-preview-box">
              <div className="reimb-preview-head">
                <div className="reimb-preview-title">
                  <CheckCircle2 size={16} />
                  <span>智能识别完成：{parsed.payload.fileName}</span>
                </div>
                <span className="reimb-preview-cols">
                  识别列：{parsed.detectedColumns.remark} · {parsed.detectedColumns.username} ·{' '}
                  {parsed.detectedColumns.amount} · {parsed.detectedColumns.parent}
                </span>
              </div>

              <div className="reimb-preview-stats tabular-nums">
                <div className="reimb-pstat">
                  <span>扫描总行数</span>
                  <strong>{previewSummary.totalRows.toLocaleString('en-US')} 行</strong>
                </div>
                <div className="reimb-pstat">
                  <span>识别上下级成员</span>
                  <strong>{previewSummary.memberCount} 人</strong>
                </div>
                <div className="reimb-pstat accent">
                  <span>7 大费用报销净额</span>
                  <strong>¥{formatMoney(previewSummary.expenseNet)}</strong>
                  <small>
                    {previewSummary.expenseCount} 笔
                    {previewSummary.reversalCount > 0
                      ? `（含 ${previewSummary.reversalCount} 笔误发扣回）`
                      : ''}
                  </small>
                </div>
                <div className="reimb-pstat">
                  <span>本次新增 / 跳过重复</span>
                  <strong>
                    +{previewSummary.newEntries} / {previewSummary.dupEntries}
                  </strong>
                  <small>另识别业务奖励 {previewSummary.bonusCount} 笔（可筛选查看）</small>
                </div>
              </div>

              <div className="reimb-preview-cats tabular-nums">
                {previewSummary.categories.map((c) => (
                  <span
                    key={c.id}
                    className={`reimb-pcat-chip ${c.meta.isDefaultExpense ? '' : 'muted'}`}
                  >
                    <span className="reimb-dot" style={{ background: c.meta.color }} />
                    <span>{c.meta.shortLabel}</span>
                    <strong>¥{formatMoney(c.net)}</strong>
                    <small>{c.count}笔</small>
                  </span>
                ))}
              </div>

              <div className="reimb-import-controls">
                <label className="reimb-field">
                  <span>本次导入批次标签（方便后续按月份/周次筛选）</span>
                  <input
                    type="text"
                    className="text-input"
                    value={batchLabel}
                    placeholder="例如：2026年11月完整账单"
                    onChange={(e) => setBatchLabel(e.target.value)}
                  />
                </label>

                <div className="reimb-mode-row">
                  <label className={`reimb-mode-pill ${importMode === 'merge' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="reimb-import-mode"
                      checked={importMode === 'merge'}
                      onChange={() => setImportMode('merge')}
                    />
                    <span>累计合并导入（自动按提现码去重 + 补全上下级树）</span>
                  </label>
                  <label className={`reimb-mode-pill ${importMode === 'replace' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="reimb-import-mode"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                    />
                    <span>清空旧记录并覆盖导入（保留已起的中文备注名）</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Batch Management Section */}
          {batches.length > 0 && (
            <div className="reimb-batch-section">
              <div className="reimb-batch-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <History size={14} />
                  <strong>已导入账单批次（共 {batches.length} 批）</strong>
                </span>
                <button
                  type="button"
                  className="btn-outline reimb-danger-btn"
                  disabled={submitting}
                  onClick={() => {
                    if (
                      window.confirm(
                        '确定清空全部已导入的报销记录吗？（收益表数据绝不受影响，已起的成员中文备注名会保留）',
                      )
                    ) {
                      void onClearAll();
                    }
                  }}
                >
                  <Trash2 size={12} />
                  <span>清空全部报销</span>
                </button>
              </div>
              <div className="reimb-batch-list tabular-nums">
                {batches.map((b) => (
                  <div key={b.id} className="reimb-batch-item">
                    <div className="reimb-batch-info">
                      <strong>{b.label}</strong>
                      <span>
                        {b.fileName} · 扫描 {b.totalRowsScanned.toLocaleString('en-US')} 行 ·
                        新增 {b.entriesAdded} 笔 · 识别 {b.memberCountDiscovered} 人 ·{' '}
                        {formatDateTimeShort(b.importedAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn-outline reimb-danger-btn"
                      disabled={submitting}
                      onClick={() => {
                        if (window.confirm(`确定撤销并删除批次「${b.label}」吗？`)) {
                          void onDeleteBatch(b.id);
                        }
                      }}
                    >
                      <Trash2 size={12} />
                      <span>撤销此批</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-outline"
            disabled={submitting}
            onClick={onClose}
          >
            关闭
          </button>
          <button
            type="button"
            id="reimb-confirm-import-btn"
            className="btn-primary"
            disabled={!parsed || submitting}
            onClick={() => void handleConfirmImport()}
          >
            {submitting ? (
              <>
                <Loader2 size={14} className="spin-icon" />
                <span>正在保存并同步…</span>
              </>
            ) : (
              <>
                <Upload size={14} />
                <span>
                  {parsed
                    ? `确认导入（新增 ${previewSummary?.newEntries ?? 0} 笔）`
                    : '请先选择 Excel / CSV 文件'}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
