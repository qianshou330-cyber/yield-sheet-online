import { describe, expect, it } from 'vitest';
import { createSeedWorkbook, resolveMonthSheet } from '../shared/seedData.ts';
import { buildBatchPngTasks, crc32, createZipBytes, sanitizeFileNamePart } from '../src/utils/zip.ts';

describe('Batch PNG export planner & zero-dependency ZIP archive', () => {
  it('plans 6 PNG tasks for default 2 plans (12,000 / 16,000) x 3 tiers', () => {
    const wb = createSeedWorkbook();
    const nov = resolveMonthSheet(wb, '2026-11');
    expect(nov.plans.length).toBe(2);

    const tasks = buildBatchPngTasks({
      month: nov,
      selectedPlanIds: nov.plans.map((p) => p.id),
      selectedTierIds: ['regular', 'promoter', 'partner'],
      primaryKind: 'report-desktop',
      includeMindmap: false,
    });

    expect(tasks).toHaveLength(6);
    expect(tasks[0].fileNameBase).toContain('11月');
    expect(tasks[0].fileNameBase).toContain('普通成员2期');
    expect(tasks[5].fileNameBase).toContain('合伙人4期');
  });

  it('adds 2 mindmap tasks (total 8) when includeMindmap is enabled', () => {
    const wb = createSeedWorkbook();
    const nov = resolveMonthSheet(wb, '2026-11');

    const tasks = buildBatchPngTasks({
      month: nov,
      selectedPlanIds: nov.plans.map((p) => p.id),
      selectedTierIds: ['regular', 'promoter', 'partner'],
      primaryKind: 'report-mobile',
      includeMindmap: true,
    });

    expect(tasks).toHaveLength(8);
    expect(tasks.filter((t) => t.kind === 'mindmap')).toHaveLength(2);
    expect(tasks.filter((t) => t.kind === 'report-mobile')).toHaveLength(6);
  });

  it('respects custom subset selections and sanitizes filenames', () => {
    expect(sanitizeFileNamePart('11/30: 测试*文件?')).toBe('11-30-测试-文件-');
    const wb = createSeedWorkbook();
    const nov = resolveMonthSheet(wb, '2026-11');

    const tasks = buildBatchPngTasks({
      month: nov,
      selectedPlanIds: [nov.plans[0].id],
      selectedTierIds: ['partner'],
      primaryKind: 'table',
    });

    expect(tasks).toHaveLength(1);
    expect(tasks[0].kind).toBe('table');
    expect(tasks[0].tierId).toBe('partner');
  });

  it('produces valid STORE-mode ZIP bytes with UTF-8 Chinese filenames and exact payloads', () => {
    const payloadA = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
    const payloadB = new TextEncoder().encode('Allin 收益明细测试数据');

    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);

    const zip = createZipBytes([
      { name: '11月-12000本金-普通成员2期.png', data: payloadA },
      { name: '11月-16000本金-合伙人4期.png', data: payloadB },
    ]);

    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // Local header signature PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // UTF-8 flag bit 11 (0x0800)
    expect(view.getUint16(6, true)).toBe(0x0800);
    // End of central directory signature PK\x05\x06 at tail - 22
    const eocdOffset = zip.length - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    expect(view.getUint16(eocdOffset + 8, true)).toBe(2);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(2);

    // Verify first entry payload bytes sit right after local header + UTF-8 filename
    const nameLen = view.getUint16(26, true);
    const extractedName = new TextDecoder().decode(zip.slice(30, 30 + nameLen));
    expect(extractedName).toBe('11月-12000本金-普通成员2期.png');
    const extractedPayloadA = zip.slice(30 + nameLen, 30 + nameLen + payloadA.length);
    expect(Array.from(extractedPayloadA)).toEqual(Array.from(payloadA));
  });
});
