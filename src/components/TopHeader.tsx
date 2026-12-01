import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Cloud,
  Download,
  FileJson,
  FileSpreadsheet,
  GitBranch,
  History,
  Image as ImageIcon,
  Pencil,
  Presentation,
  ReceiptText,
  RotateCcw,
  Settings,
  Share2,
  Sparkles,
  Table2,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import type { NumberFormatMode, RoundingMode, TableAlignMode } from '../../shared/types.ts';
import type { StorageConnectionInfo } from '../api/client.ts';
import { FONT_PRESET_OPTIONS, type FontPreset } from '../utils/fonts.ts';
import { formatTimeClock } from '../utils/format.ts';
import type { AppTheme } from './report/ReportDocument.tsx';

interface TopHeaderProps {
  title: string;
  tierShortLabel: string;
  theme: AppTheme;
  onToggleTheme: () => void;
  fontPreset: FontPreset;
  onChangeFontPreset: (preset: FontPreset) => void;
  onTitleChange: (nextTitle: string) => void;
  connection: StorageConnectionInfo;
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
  hideBlankOnQuickExport: boolean;
  onToggleHideBlankOnQuickExport: () => void;
  roundingMode: RoundingMode;
  onChangeRoundingMode: (mode: RoundingMode) => void;
  onOpenMindmapView: () => void;
  onOpenReportView: () => void;
  onOpenReimbursementView: () => void;
  onOpenCloudConfig: () => void;
  onOpenReleaseNotes: () => void;
  latestReleaseVersion: string;
  onCopyShareLink: () => void;
  onOpenHistory: () => void;
  onExportPng: () => void;
  onExportExcel: () => void;
  onExportBackupJson: () => void;
  onImportBackupJson: (file: File) => void;
  onResetSeed: () => void;
  exportingPng: boolean;
}

function splitTitleAndTierBadge(rawTitle: string, fallbackBadge: string): {
  mainTitle: string;
  badgeText: string;
} {
  const match = /^(.*?)【([^】]+)】(.*)$/.exec(rawTitle.trim());
  if (match) {
    const main = match[1].trim();
    const tierName = match[2].trim();
    const tail = match[3].trim();
    const compactTail = tail.replace(/^一天/, '');
    return {
      mainTitle: main || rawTitle,
      badgeText: compactTail ? `${tierName} · ${compactTail}` : tierName,
    };
  }
  return {
    mainTitle: rawTitle,
    badgeText: fallbackBadge,
  };
}

export function TopHeader({
  title,
  tierShortLabel,
  theme,
  onToggleTheme,
  fontPreset,
  onChangeFontPreset,
  onTitleChange,
  connection,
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
  hideBlankOnQuickExport,
  onToggleHideBlankOnQuickExport,
  roundingMode,
  onChangeRoundingMode,
  onOpenMindmapView,
  onOpenReportView,
  onOpenReimbursementView,
  onOpenCloudConfig,
  onOpenReleaseNotes,
  latestReleaseVersion,
  onCopyShareLink,
  onOpenHistory,
  onExportPng,
  onExportExcel,
  onExportBackupJson,
  onImportBackupJson,
  onResetSeed,
  exportingPng,
}: TopHeaderProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);
  const [openMenu, setOpenMenu] = useState<'export' | 'settings' | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { mainTitle, badgeText } = splitTitleAndTierBadge(title, tierShortLabel);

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

  let syncLabel: string;
  let syncDotClass = '';
  let syncPillVariant = '';
  let syncTooltip: string;

  if (connection.mode === 'server') {
    if (saving) {
      syncLabel = '正在保存至服务器…';
      syncDotClass = 'saving';
    } else if (connected) {
      syncLabel = `服务器实时同步 · ${Math.max(1, onlineCount)} 人在线`;
      syncDotClass = '';
      syncPillVariant = 'cloud-ok';
    } else {
      syncLabel = '服务器重连中…';
      syncDotClass = 'offline';
      syncPillVariant = 'cloud-err';
    }
    syncTooltip = '数据直接保存在你的服务器并实时同步给所有在线设备，点击查看服务器同步状态';
  } else if (connection.mode === 'github') {
    if (
      saving ||
      connection.githubSyncStatus === 'syncing' ||
      connection.githubSyncStatus === 'pending'
    ) {
      syncLabel = '正在同步至 GitHub…';
      syncDotClass = 'saving';
      syncPillVariant = 'local-warn';
      syncTooltip = `正在将最新改动写入 ${connection.githubRepo}`;
    } else if (connection.githubSyncStatus === 'error') {
      syncLabel = 'GitHub 同步失败 · 点击排查';
      syncDotClass = 'offline';
      syncPillVariant = 'cloud-err';
      syncTooltip = connection.githubSyncError || '点击检查 GitHub Token 或网络设置';
    } else if (connection.githubCanWrite) {
      syncLabel = 'GitHub 云端自动保存';
      syncDotClass = '';
      syncPillVariant = 'cloud-ok';
      syncTooltip = `已连接 ${connection.githubRepo}，每次修改自动保存至仓库，跨设备/微信打开自动加载最新数据`;
    } else {
      syncLabel = connection.hasUnsyncedLocalEdits
        ? '未填 Token · 点此上传云端'
        : 'GitHub 云端已同步 · 填 Token 可保存';
      syncDotClass = 'saving';
      syncPillVariant = 'local-warn';
      syncTooltip = `已自动从 ${connection.githubRepo} 拉取最新数据；点击填入 1 次 GitHub Token 即可开启编辑自动保存上云`;
    }
  } else if (connection.localWriteError) {
    syncLabel = '本地保存失败';
    syncDotClass = 'offline';
    syncPillVariant = 'cloud-err';
    syncTooltip = connection.localWriteError;
  } else {
    syncLabel = '仅本机暂存 · 未连云端';
    syncDotClass = 'saving';
    syncPillVariant = 'local-warn';
    syncTooltip = '当前未开启云端同步，点击开启 GitHub 仓库直连或接入云端后端';
  }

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
              <span className="title-row-inline">
                <h1>{mainTitle}</h1>
                <span className="title-tier-pill">{badgeText}</span>
              </span>
              <Pencil size={14} className="title-edit-icon hide-on-export" />
            </button>
          )}
          <p className="header-subtitle">
            <span>按月独立统计与截图 · 改一处 6 表自动复利重算 · 单击单元格直接编辑</span>
            {updatedAt && (
              <span className="tabular-nums">
                版本 v{version} · 更新于 {formatTimeClock(updatedAt)}
              </span>
            )}
          </p>
        </div>
      </div>

      <div className="header-actions hide-on-export" ref={menuRef}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onImportBackupJson(file);
            }
            e.target.value = '';
          }}
        />

        <button
          type="button"
          id="sync-status-btn"
          className={`sync-pill sync-pill-btn ${syncPillVariant}`}
          role="status"
          aria-live="polite"
          onClick={onOpenCloudConfig}
          title={syncTooltip}
        >
          <span className={`sync-dot ${syncDotClass}`} />
          <span>{syncLabel}</span>
        </button>

        <div className="header-view-switch" role="tablist" aria-label="视图模式切换">
          <button
            type="button"
            id="nav-view-edit"
            className="header-view-btn active"
            aria-selected="true"
          >
            <Table2 size={13} />
            <span>在线填表</span>
          </button>
          <button
            type="button"
            id="open-mindmap-view-btn"
            className="header-view-btn"
            onClick={onOpenMindmapView}
            title="切换至全新「✦ 收益脑图」全景交互视图，10 秒看懂三档复利差异"
          >
            <GitBranch size={13} />
            <span>收益脑图</span>
          </button>
          <button
            type="button"
            id="open-report-view-btn"
            className="header-view-btn"
            onClick={onOpenReportView}
            title="切换至客户汇报模式，一键导出单张或全套 6 张高清月报 / 手机竖版战报"
          >
            <Presentation size={13} />
            <span>客户汇报</span>
          </button>
          <button
            type="button"
            id="open-reimbursement-view-btn"
            className="header-view-btn"
            onClick={onOpenReimbursementView}
            title="切换至「报销统计」，支持导入 Excel 自动识别上下级关系与报销金额（聚餐报销和餐费自动归为一类）"
          >
            <ReceiptText size={13} />
            <span>报销统计</span>
          </button>
        </div>

        <button
          type="button"
          id="theme-toggle-btn"
          className="theme-toggle-btn"
          onClick={onToggleTheme}
          title={
            theme === 'classic'
              ? '一键切换为全新「黑曜石高定」皮肤（自动记住你的个人偏好）'
              : '一键切回熟悉的「经典深蓝白金」风格'
          }
        >
          <span className="theme-toggle-dot" aria-hidden="true" />
          <span>{theme === 'classic' ? '黑曜石高定' : '切回经典蓝白'}</span>
        </button>

        <button
          type="button"
          className="header-btn"
          onClick={onCopyShareLink}
          title={
            connection.mode === 'server' || connection.mode === 'github'
              ? '复制当前在线链接发给同事或客户，对方打开即自动拉取最新云端数据'
              : '将当前编辑好的全部数据打包进分享链接并复制，发给他人打开即导入'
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
                  onOpenMindmapView();
                }}
              >
                <span className="dropdown-item-left">
                  <GitBranch size={15} />
                  <span>导出✦收益全景脑图</span>
                </span>
              </button>
              <button
                type="button"
                id="export-table-png-menu-btn"
                className="dropdown-item"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onExportPng();
                }}
              >
                <span className="dropdown-item-left">
                  <ImageIcon size={15} />
                  <span>导出表格高清图 (单张 / 全套6张)</span>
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
                  <span>导出当月 Excel (.xlsx)</span>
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
                id="open-release-notes-menu-btn"
                className="dropdown-item"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenReleaseNotes();
                }}
              >
                <span className="dropdown-item-left">
                  <Sparkles size={14} />
                  <span>更新说明（{latestReleaseVersion}）</span>
                </span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenCloudConfig();
                }}
              >
                <span className="dropdown-item-left">
                  <Cloud size={14} />
                  <span>服务器同步状态</span>
                </span>
              </button>
              <div className="dropdown-divider" />
              <div className="dropdown-section-label">
                <Type size={12} />
                <span>字体风格（全站 &amp; 导图生效）</span>
              </div>
              {FONT_PRESET_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  id={`font-preset-${opt.id}-btn`}
                  className="dropdown-item"
                  role="menuitemradio"
                  aria-checked={fontPreset === opt.id}
                  onClick={() => onChangeFontPreset(opt.id)}
                >
                  <span className="dropdown-item-stack">
                    <span>{opt.label}</span>
                    <span className="dropdown-item-desc">{opt.desc}</span>
                  </span>
                  {fontPreset === opt.id && <Check size={14} />}
                </button>
              ))}
              <div className="dropdown-divider" />
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={onToggleHideBlankOnQuickExport}
              >
                <span>快速截图隐藏未录入空行</span>
                {hideBlankOnQuickExport && <Check size={14} />}
              </button>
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
                className="dropdown-item"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onExportBackupJson();
                }}
              >
                <span className="dropdown-item-left">
                  <FileJson size={14} />
                  <span>导出全部数据备份 (.json)</span>
                </span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  fileInputRef.current?.click();
                }}
              >
                <span className="dropdown-item-left">
                  <Upload size={14} />
                  <span>导入备份恢复 (.json)</span>
                </span>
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
                  <span>恢复默认 11 月与 12 月数据</span>
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
