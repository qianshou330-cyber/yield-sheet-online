import type { ComputedTierSheet } from '../../shared/types.ts';

export interface ExportPngOptions {
  fixedWidth?: number;
  hideBlankRows?: boolean;
}

export async function exportElementToPng(
  targetEl: HTMLElement,
  fileNameBase: string,
  fixedWidthOrOptions?: number | ExportPngOptions,
): Promise<void> {
  const { toPng } = await import('html-to-image');

  const options: ExportPngOptions =
    typeof fixedWidthOrOptions === 'number'
      ? { fixedWidth: fixedWidthOrOptions }
      : fixedWidthOrOptions ?? {};

  const tableEl = targetEl.querySelector('.yield-table') as HTMLElement | null;
  const computedWidth =
    options.fixedWidth ??
    (tableEl
      ? Math.max(targetEl.scrollWidth, tableEl.scrollWidth + 56)
      : targetEl.scrollWidth);

  const prevWidth = targetEl.style.width;
  const prevMinWidth = targetEl.style.minWidth;
  targetEl.classList.add('export-capture-mode');
  if (options.hideBlankRows) {
    targetEl.classList.add('hide-blank-on-export');
  }
  targetEl.style.width = `${computedWidth}px`;
  targetEl.style.minWidth = `${computedWidth}px`;

  try {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    await new Promise((resolve) => setTimeout(resolve, 60));

    const dataUrl = await toPng(targetEl, {
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      cacheBust: true,
      width: computedWidth,
    });

    const link = document.createElement('a');
    link.download = `${fileNameBase}.png`;
    link.href = dataUrl;
    link.click();
  } finally {
    targetEl.style.width = prevWidth;
    targetEl.style.minWidth = prevMinWidth;
    targetEl.classList.remove('export-capture-mode', 'hide-blank-on-export');
  }
}

export async function exportSheetToPng(
  cardEl: HTMLElement,
  fileNameBase: string,
  options?: { hideBlankRows?: boolean },
): Promise<void> {
  return exportElementToPng(cardEl, fileNameBase, {
    hideBlankRows: options?.hideBlankRows,
  });
}

export async function exportSheetToExcel(
  sheet: ComputedTierSheet,
  fileNameBase: string,
): Promise<void> {
  const XLSX = await import('xlsx');

  const headers: string[] = ['日期', '起投仓位'];
  for (let i = 0; i < sheet.meta.sessionCount; i += 1) {
    const label = sheet.meta.sessionShortHeaders[i];
    headers.push(`${label}-品种`, `${label}-涨幅`, `${label}-收益`);
    if (i < sheet.meta.sessionCount - 1) {
      headers.push(`${label}-最新仓位`);
    }
  }
  headers.push('当天总收益', '最新仓位', '备注');

  const aoa: Array<Array<string | number>> = [[sheet.title], headers];

  for (const row of sheet.rows) {
    const line: Array<string | number> = [row.dateLabel, row.startPosition];

    if (row.rowType === 'weekend') {
      const desc = sheet.meta.hasWeekendBonus
        ? `周末增值订单收益${row.weekendBonusLossComp ? '亏损补' : ''}${row.weekendBonusRate ?? 0}%+周末统一买入理财收益${row.weekendFinanceRate ?? 0}%`
        : `周末统一买入理财日收益${row.weekendFinanceRate ?? 0}%`;

      const sessionColsCount = (sheet.meta.sessionCount - 1) * 4 + 3;
      for (let c = 0; c < sessionColsCount; c += 1) {
        line.push(c === 0 ? desc : '');
      }
    } else {
      for (let i = 0; i < sheet.meta.sessionCount; i += 1) {
        const s = row.sessions[i];
        line.push(
          s.asset || '',
          s.rate === null ? '' : `${s.isLossComp ? '亏损补' : ''}${s.rate}%`,
          s.profit === null ? '' : s.profit,
        );
        if (i < sheet.meta.sessionCount - 1) {
          line.push(s.positionAfter === null ? '' : s.positionAfter);
        }
      }
    }

    line.push(
      row.dailyTotalProfit === null ? '' : row.dailyTotalProfit,
      row.endPosition,
      row.remark,
    );
    aoa.push(line);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];

  const wb = XLSX.utils.book_new();
  const safeSheetName =
    `${sheet.monthLabel}-${sheet.meta.label}`.replace(/[\\/?*[\]:]/g, '-').slice(0, 31) ||
    '收益表';
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
  XLSX.writeFile(wb, `${fileNameBase}.xlsx`);
}
