import { describe, expect, it } from 'vitest';
import { CURRENT_APP_VERSION, LATEST_RELEASE_NOTE, RELEASE_NOTES } from '../shared/releaseNotes.ts';
import {
  DEFAULT_FONT_PRESET,
  FONT_PRESET_OPTIONS,
  unicodeRangeIntersects,
} from '../src/utils/fonts.ts';
import {
  formatPrincipalLabel,
  formatSignedMoney,
  formatSignedPrincipalLabel,
  formatSignedRate,
} from '../src/utils/format.ts';

describe('fonts & unicode-range filtering', () => {
  it('defaults to Apple Silky Full Rounded (apple-round) with 3 presets available', () => {
    expect(DEFAULT_FONT_PRESET).toBe('apple-round');
    expect(FONT_PRESET_OPTIONS.map((o) => o.id)).toEqual([
      'apple-round',
      'apple-pingfang',
      'alimama-fangyuan',
    ]);
  });

  it('matches unicode-range segments accurately for selective WOFF2 embedding', () => {
    const used = new Set<number>([
      '1'.codePointAt(0)!,
      '+'.codePointAt(0)!,
      '金'.codePointAt(0)!, // U+91D1
      '报'.codePointAt(0)!, // U+62A5
    ]);

    expect(unicodeRangeIntersects('', used)).toBe(true);
    expect(unicodeRangeIntersects(undefined, used)).toBe(true);
    expect(unicodeRangeIntersects('U+0000-00FF', used)).toBe(true);
    expect(unicodeRangeIntersects('U+9100-91FF', used)).toBe(true);
    expect(unicodeRangeIntersects('U+62A5', used)).toBe(true);
    expect(unicodeRangeIntersects('U+91??', used)).toBe(true);
    expect(unicodeRangeIntersects('U+4E00-4EFF, U+62A5', used)).toBe(true);

    expect(unicodeRangeIntersects('U+4E00-4EFF', used)).toBe(false);
    expect(unicodeRangeIntersects('U+0400-045F', used)).toBe(false);
    expect(unicodeRangeIntersects('U+0000-00FF', new Set())).toBe(false);
  });
});

describe('financial formatting edge cases (v2.3 bugfixes)', () => {
  it('formats principals and adjustments with thousands commas and no ugly .00 suffix', () => {
    expect(formatPrincipalLabel(12000)).toBe('12,000');
    expect(formatPrincipalLabel(16000)).toBe('16,000');
    expect(formatPrincipalLabel(12500.5)).toBe('12,500.5');
    expect(formatSignedPrincipalLabel(37600)).toBe('+37,600');
    expect(formatSignedPrincipalLabel(-24000)).toBe('-24,000');
    expect(formatSignedPrincipalLabel(0)).toBe('0');
  });

  it('never produces +- double signs for negative returns or negative daily profit', () => {
    expect(formatSignedRate(-12.34)).toBe('-12.34%');
    expect(formatSignedRate(0)).toBe('0.00%');
    expect(formatSignedRate(241.31)).toBe('+241.31%');

    expect(formatSignedMoney(-150.25, 'standard')).toBe('-150.25');
    expect(formatSignedMoney(0, 'standard')).toBe('0.00');
    expect(formatSignedMoney(1461.18, 'standard')).toBe('+1,461.18');
  });
});

describe('release notes integrity', () => {
  it('keeps CURRENT_APP_VERSION synchronized with latest plain-language release note', () => {
    expect(CURRENT_APP_VERSION).toBe('2.4.1');
    expect(LATEST_RELEASE_NOTE.appVersion).toBe(CURRENT_APP_VERSION);
    expect(RELEASE_NOTES[0]).toBe(LATEST_RELEASE_NOTE);
    expect(LATEST_RELEASE_NOTE.added.length).toBeGreaterThan(0);
    expect(LATEST_RELEASE_NOTE.improved.length).toBeGreaterThan(0);
    expect(LATEST_RELEASE_NOTE.fixed.length).toBeGreaterThan(0);
  });
});
