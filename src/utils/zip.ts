import { TIER_METAS, TIER_ORDER, type MonthSheet, type PrincipalPlan, type TierId } from '../../shared/types.ts';

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Zero-dependency standard ZIP builder (STORE mode, UTF-8 filename flag bit 11).
 * PNG files are already deflate-compressed, so STORE produces instant, lossless
 * archives that open natively on Windows, macOS, iOS, and Android.
 */
export function createZipBytes(entries: ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const checksum = crc32(data);

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed (2.0)
    lv.setUint16(6, 0x0800, true); // General purpose flag: UTF-8 filename
    lv.setUint16(8, 0, true); // Compression method: 0 (STORE)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // Extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // Extra
    cv.setUint16(32, 0, true); // Comment
    cv.setUint16(34, 0, true); // Disk number
    cv.setUint16(36, 0, true); // Internal attrs
    cv.setUint32(38, 0, true); // External attrs
    cv.setUint32(42, offset, true); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);

  // End of central directory record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);
  return output;
}

export function createZipBlob(entries: ZipEntryInput[]): Blob {
  const bytes = createZipBytes(entries);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: 'application/zip' });
}

export type BatchExportKind = 'report-desktop' | 'report-mobile' | 'table' | 'mindmap';

export interface BatchExportTask {
  key: string;
  kind: BatchExportKind;
  planId: string;
  planName: string;
  tierId: TierId;
  tierLabel: string;
  displayLabel: string;
  fileNameBase: string;
}

export function sanitizeFileNamePart(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '')
    .trim();
}

export function buildBatchPngTasks(params: {
  month: MonthSheet;
  selectedPlanIds: string[];
  selectedTierIds: TierId[];
  primaryKind: 'report-desktop' | 'report-mobile' | 'table';
  includeMindmap?: boolean;
  mindmapFocusTierId?: TierId;
}): BatchExportTask[] {
  const {
    month,
    selectedPlanIds,
    selectedTierIds,
    primaryKind,
    includeMindmap = false,
    mindmapFocusTierId = 'partner',
  } = params;

  const planSet = new Set(selectedPlanIds);
  const tierSet = new Set(selectedTierIds);
  const plans: PrincipalPlan[] = month.plans.filter((p) => planSet.has(p.id));
  const tiers: TierId[] = TIER_ORDER.filter((t) => tierSet.has(t));

  const kindSuffix =
    primaryKind === 'report-mobile'
      ? '手机竖版战报'
      : primaryKind === 'report-desktop'
        ? '完整私募月报'
        : '收益明细表';

  const tasks: BatchExportTask[] = [];
  for (const plan of plans) {
    for (const tierId of tiers) {
      const meta = TIER_METAS[tierId];
      const fileBase = sanitizeFileNamePart(
        `${month.monthLabel}-${plan.name}-${meta.label}${meta.sessionCount}期-${kindSuffix}`,
      );
      tasks.push({
        key: `${primaryKind}:${plan.id}:${tierId}`,
        kind: primaryKind,
        planId: plan.id,
        planName: plan.name,
        tierId,
        tierLabel: meta.shortLabel,
        displayLabel: `${plan.name} · ${meta.shortLabel}`,
        fileNameBase: fileBase,
      });
    }
    if (includeMindmap) {
      const fileBase = sanitizeFileNamePart(`${month.monthLabel}-${plan.name}-收益全景脑图`);
      tasks.push({
        key: `mindmap:${plan.id}`,
        kind: 'mindmap',
        planId: plan.id,
        planName: plan.name,
        tierId: mindmapFocusTierId,
        tierLabel: '三档全景脑图',
        displayLabel: `${plan.name} · ✦ 收益全景脑图`,
        fileNameBase: fileBase,
      });
    }
  }
  return tasks;
}
