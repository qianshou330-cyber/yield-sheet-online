import type { NumberFormatMode } from '../../shared/types.ts';

export function formatMoney(
  value: number | null | undefined,
  mode: NumberFormatMode = 'standard',
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  if (mode === 'compact') {
    const fixed = Number(value.toFixed(2));
    return String(fixed);
  }
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatSignedMoney(
  value: number,
  mode: NumberFormatMode = 'standard',
): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${formatMoney(value, mode)}`;
}

/**
 * Formats principal or adjustment amounts with thousands commas while omitting trailing `.00`
 * (e.g. 12000 -> "12,000", 12500.5 -> "12,500.5").
 */
export function formatPrincipalLabel(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function formatSignedPrincipalLabel(value: number): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${formatPrincipalLabel(value)}`;
}


export function formatRate(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) {
    return '—';
  }
  return `${rate.toFixed(2)}%`;
}

export function formatSignedRate(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) {
    return '—';
  }
  const prefix = rate > 0 ? '+' : '';
  return `${prefix}${rate.toFixed(2)}%`;
}

export function formatTimeClock(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatDateTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Parse flexible user input into a percentage rate and optional loss-compensation flag.
 * Supports: "0.76", "0.76%", "亏损补0.5%", "亏补 0.5", "" (clears value).
 */
export function parseRateInput(
  raw: string,
  currentLossComp: boolean,
): { rate: number | null; isLossComp: boolean; valid: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { rate: null, isLossComp: false, valid: true };
  }

  let isLossComp = currentLossComp;
  let cleaned = trimmed;
  if (/亏损补|亏补|补/.test(cleaned)) {
    isLossComp = true;
    cleaned = cleaned.replace(/亏损补|亏补|补/g, '').trim();
  }

  cleaned = cleaned.replace(/[%％]/g, '').trim();
  if (!cleaned) {
    return { rate: null, isLossComp, valid: false };
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { rate: null, isLossComp, valid: false };
  }
  return {
    rate: Math.round(num * 10000) / 10000,
    isLossComp,
    valid: true,
  };
}
