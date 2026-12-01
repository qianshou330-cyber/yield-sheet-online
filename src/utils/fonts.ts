export type FontPreset = 'apple-round' | 'apple-pingfang' | 'alimama-fangyuan';

export const FONT_PREF_KEY = 'yield_sheet_font_preset_v1';
export const DEFAULT_FONT_PRESET: FontPreset = 'apple-round';

export interface FontPresetOption {
  id: FontPreset;
  label: string;
  desc: string;
}

export const FONT_PRESET_OPTIONS: FontPresetOption[] = [
  {
    id: 'apple-round',
    label: '苹果全圆丝滑风（推荐）',
    desc: 'Nunito 全圆数字 + 霞鹜 975 圆体',
  },
  {
    id: 'apple-pingfang',
    label: '苹果苹方 1:1 柔润',
    desc: 'Nunito + 苹方 / 小米 MiSans',
  },
  {
    id: 'alimama-fangyuan',
    label: '阿里方圆高定风',
    desc: 'Nunito + 阿里妈妈方圆体（外圆内方）',
  },
];

const loadedPresetMap = new Map<FontPreset, Promise<unknown>>();

export function readInitialFontPreset(): FontPreset {
  try {
    const saved = localStorage.getItem(FONT_PREF_KEY);
    if (
      saved === 'apple-round' ||
      saved === 'apple-pingfang' ||
      saved === 'alimama-fangyuan'
    ) {
      return saved;
    }
  } catch {
    // ignore storage restrictions
  }
  return DEFAULT_FONT_PRESET;
}

export function saveFontPreset(preset: FontPreset): void {
  try {
    localStorage.setItem(FONT_PREF_KEY, preset);
  } catch {
    // ignore storage restrictions
  }
}

export function applyFontPreset(preset: FontPreset): Promise<void> {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.font = preset;
  }

  let loader = loadedPresetMap.get(preset);
  if (!loader) {
    if (preset === 'apple-round') {
      loader = import('@free-fonts/lxgw-975-yuan/lxgw-975-yuan.css');
    } else if (preset === 'apple-pingfang') {
      loader = import('@luzixu/mi-sans');
    } else {
      loader = import('../styles/font-alimama.css');
    }
    loadedPresetMap.set(preset, loader);
  }

  return loader.then(() => undefined);
}

/**
 * Checks whether a CSS `unicode-range` descriptor (e.g. "U+0000-00FF, U+4E00-4EFF")
 * intersects with a set of Unicode code points present in the exported DOM.
 * Returns true when `unicodeRange` is empty (applies to all code points).
 */
export function unicodeRangeIntersects(
  unicodeRange: string | null | undefined,
  codePoints: ReadonlySet<number>,
): boolean {
  const trimmed = (unicodeRange || '').trim();
  if (!trimmed) return true;
  if (codePoints.size === 0) return false;

  const segments = trimmed.split(',');
  for (const rawSeg of segments) {
    const seg = rawSeg.trim().toUpperCase();
    if (!seg.startsWith('U+')) continue;
    const body = seg.slice(2);

    let start: number;
    let end: number;

    if (body.includes('-')) {
      const [a, b] = body.split('-');
      start = Number.parseInt(a, 16);
      end = Number.parseInt(b, 16);
    } else if (body.includes('?')) {
      start = Number.parseInt(body.replace(/\?/g, '0'), 16);
      end = Number.parseInt(body.replace(/\?/g, 'F'), 16);
    } else {
      start = Number.parseInt(body, 16);
      end = start;
    }

    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

    for (const cp of codePoints) {
      if (cp >= start && cp <= end) {
        return true;
      }
    }
  }

  return false;
}
