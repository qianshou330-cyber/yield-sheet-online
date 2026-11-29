import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  History,
  Image as ImageIcon,
  Pencil,
  Presentation,
  RotateCcw,
  Settings,
  Share2,
  Table2,
  Undo2,
} from 'lucide-react';
import type { NumberFormatMode, RoundingMode, TableAlignMode } from '../../shared/types.ts';
import type { StorageMode } from '../api/client.ts';
import { formatTimeClock } from '../utils/format.ts';

interface TopHeaderProps {
  title: string;
  onTitleChange: (nextTitle: string) => void;
  storageMode: StorageMode;
  connected: boolean;
  saving: boolean;
  onlineCount: number;
  version: number;
  updatedAt: string | null;
  canUndo: boolean;
  onUndo: () => void;
  numberFormat: NumberFormatMode;
  onToggleNumberFormat: () => void;
  tableAlign: TableAlignMode;
  onToggleTableAlign: () => void;
  compactRows: boolean;
  onToggleCompactRows: () => void;
  roundingMode: RoundingMode;
  onChangeRoundingMode: (mode: RoundingMode) => void;
  onOpenReportView: () => void;
  onCopyShareLink: () => void;
  onOpenHistory: () => void;
  onExportPng: () => void;
  onExportExcel: () => void;
  onResetSeed: () => void;
  exportingPng: boolean;
}

export function TopHeader({
  title,
  onTitleChange,
  storageMode,
  connected,
  saving,
  onlineCount,
  version,
  updatedAt,
  canUndo,
  onUndo,
  numberFormat,
  onToggleNumberFormat,
  tableAlign,
  onToggleTableAlign,
  compactRows,
  onToggleCompactRows,
  roundingMode,
  onChangeRoundingMode,
  onOpenReportView,
  onCopyShareLink,
  onOpenHistory,
  onExportPng,
  onExportExcel,
  onResetSeed,
  exportingPng,
}: TopHeaderProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);
  const [openMenu, setOpenMenu] = useState<'export' | 'settings' | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraftTitle(title);
  }, [title]);

  useEffect(() => {
    if (!openMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openMenu]);

  const commitTitle = () => {
    setEditingTitle(false);
    const trimmed = draftTitle.trim();
    if (trimmed !== title) {
      onTitleChange(trimmed);
    }
  };

  const syncLabel = saving
    ? '保存中…'
    : storageMode === 'local'
      ? '在线独立版 · 自动保存'
      : connected
        ? `实时同步 · ${Math.max(1, onlineCount)} 人在线`
        : '连接重连中…';

  return (
    <header className="top-header">
      <div className="header-brand">
        <div className="brand-emblem" aria-hidden="true">
          <Table2 size={20} strokeWidth={2} />
        </div>
        <div className="title-block">
          {editingTitle ? (
            <input
              id="sheet-title-input"
              className="title-input"
              value={draftTitle}
              autoFocus
              aria-label="编辑表格标题"
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTitle();
                if (e.key === 'Escape') {
                  setDraftTitle(title);
                  setEditingTitle(false);
                }
              }}
            />
          ) : (
            <button
              type="button"
              id="sheet-title-btn"
              className="title-editable-btn"
              title="单击直接修改当前表格标题（清空可恢复自动联动标题）"
              onClick={() => {
                setDraftTitle(title);
                setEditingTitle(true);
              }}
            >
              <h1>{title}</h1>
              <Pencil size={14} className="title-edit-icon hide-on-export" />
            </button>
          )}
          <p className="header-subtitle">
            <span>共享每日行情 · 改一处 6 表自动复利重算 · 单击单元格直接编辑</span>
            {updatedAt && (
              <span className="tabular-nums">
                版本 v{version} · 更新于 {formatTimeClock(updatedAt)}
              </span>
            )}
          </p>
        </div>
      </div>

      <div className="header-actions hide-on-export" ref={menuRef}>
        <div
          className="sync-pill"
          role="status"
          aria-live="polite"
          title={
            storageMode === 'server'
              ? '多人打开同一链接可直接编辑并实时同步'
              : '纯静态在线模式：数据保存在本机，可点击「分享」生成带数据链接发给他人'
          }
        >
          <span
            className={`sync-dot ${saving ? 'saving' : connected ? '' : 'offline'}`}
          />
          <span>{syncLabel}</span>
        </div>

        <button
          type="button"
          id="open-report-view-btn"
          className="header-btn header-btn-gold"
          onClick={onOpenReportView}
          title="切换至纯白金私募月报模式，带复利走势图、三档对比，一键导出发客户的超清长图或手机竖版战报"
        >
          <Presentation size={14} />
          <span>客户汇报视图</span>
        </button>

        <button
          type="button"
          className="header-btn"
          onClick={onCopyShareLink}
          title={
            storageMode === 'server'
              ? '复制当前协作链接发给同事或团队直接打开编辑'
              : '将当前编辑好的全部数据打包进分享链接并复制，发给他人打开即同步'
          }
        >
          <Share2 size={14} />
          <span>分享</span>
        </button>

        <button
          type="button"
          className="header-btn"
          disabled={!canUndo}
          onClick={onUndo}
          title="撤销上一次修改"
        >
          <Undo2 size={14} />
          <span>撤销</span>
        </button>

        <button
          type="button"
          className="header-btn"
          onClick={onOpenHistory}
          title="查看修改历史并支持一键回滚"
        >
          <History size={14} />
          <span>历史</span>
        </button>

        <div className="dropdown-wrap">
          <button
            type="button"
            id="export-menu-btn"
            className="header-btn"
            disabled={exportingPng}
            onClick={() => setOpenMenu(openMenu === 'export' ? null : 'export')}
          >
            <Download size={14} />
            <span>{exportingPng ? '生成中…' : '导出'}</span>
            <ChevronDown size={13} />
          </button>
          {openMenu === 'export' && (
            <div className="dropdown-menu" role="menu">
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenReportView();
                }}
              >
                <span className="dropdown-item-left">
                  <Presentation size={15} />
                  <span>客户月报 / 手机战报图</span>
                </span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onExportPng();
                }}
              >
                <span className="dropdown-item-left">
                  <ImageIcon size={15} />
                  <span>快速导出当前表格 (PNG)</span>
                </span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onExportExcel();
                }}
              >
                <span className="dropdown-item-left">
                  <FileSpreadsheet size={15} />
                  <span>导出 Excel (.xlsx)</span>
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="dropdown-wrap">
          <button
            type="button"
            id="settings-menu-btn"
            className="header-btn"
            aria-label="表格显示与计算设置"
            onClick={() => setOpenMenu(openMenu === 'settings' ? null : 'settings')}
          >
            <Settings size={14} />
          </button>
          {openMenu === 'settings' && (
            <div className="dropdown-menu" role="menu">
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={onToggleTableAlign}
              >
                <span>表格文字居中对齐</span>
                {tableAlign === 'center' && <Check size={14} />}
              </button>
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={onToggleNumberFormat}
              >
                <span>千分位两位小数</span>
                {numberFormat === 'standard' && <Check size={14} />}
              </button>
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={onToggleCompactRows}
              >
                <span>紧凑行高模式</span>
                {compactRows && <Check size={14} />}
              </button>
              <div className="dropdown-divider" />
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={() => onChangeRoundingMode('trunc')}
              >
                <span>向下截断（与原表一致）</span>
                {roundingMode === 'trunc' && <Check size={14} />}
              </button>
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={() => onChangeRoundingMode('round')}
              >
                <span>标准四舍五入</span>
                {roundingMode === 'round' && <Check size={14} />}
              </button>
              <div className="dropdown-divider" />
              <button
                type="button"
                className="dropdown-item danger"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onResetSeed();
                }}
              >
                <span className="dropdown-item-left">
                  <RotateCcw size={14} />
                  <span>恢复默认 11 月数据</span>
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
