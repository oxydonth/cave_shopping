import { beforeEach, describe, expect, it } from 'vitest';
import * as format from './format.ts';
import { setLang } from './lang.ts';

const {
  formatDate,
  formatForInput,
  formatKcal,
  formatKilograms,
  formatMinutes,
  formatMoney,
  formatNumber,
  formatPack,
  formatPercent,
  formatTime,
  formatVolume,
  formatWeight,
  parseNumber,
} = format;

/** No-break spaces read as spaces, so that the expected texts stay legible. */
const plain = (s: string) => s.replace(/\u00a0/g, ' ');

const DAY = '2026-12-31';
const samples = () =>
  [
    formatNumber(1500),
    formatNumber(1.23456),
    formatNumber(2.55, { maxDecimals: 1 }),
    formatNumber(3, { signed: true }),
    formatNumber(-0.01, { maxDecimals: 1 }),
    formatMoney(129),
    formatMoney(-129),
    formatMoney(50, { signed: true }),
    formatMoney(0, { signed: true }),
    formatDate(DAY, 'long'),
    formatDate(DAY, 'day'),
    formatDate(DAY, 'weekday'),
    formatDate(DAY, 'weekdayNarrow'),
    formatDate(DAY, 'month'),
    formatWeight(1290),
    formatWeight(1290.4, { kg: true }),
    formatWeight(999.4, { kg: true }),
    formatWeight(999.6, { kg: true }),
    formatWeight(12900),
    formatVolume(1500),
    formatVolume(1500, { l: true }),
    formatPack(2, 500),
    formatPack(1, 1500),
    formatKilograms(72.44),
    formatKilograms(72.444, 2),
    formatMinutes(2),
    formatKcal(1850.4),
    formatPercent(0.25),
  ].map(plain);

describe('format', () => {
  beforeEach(() => setLang('en'));

  it('formats English', () => {
    expect(samples()).toEqual([
      '1,500',
      '1.235',
      '2.6',
      '+3',
      '0',
      '€1.29',
      '-€1.29',
      '+€0.50',
      '€0.00',
      '31 December 2026',
      '31 December',
      'Thursday',
      'T',
      'December 2026',
      '1290 g',
      '1.29 kg',
      '999 g',
      '1 kg',
      '12,900 g',
      '1500 ml',
      '1.5 l',
      '2 × 500 g',
      '1 × 1.5 kg',
      '72.4 kg',
      '72.44 kg',
      '2 min',
      '1,850 kcal',
      '25%',
    ]);
  });

  it('formats German', () => {
    setLang('de');
    expect(samples()).toEqual([
      '1.500',
      '1,235',
      '2,6',
      '+3',
      '0',
      '1,29 €',
      '-1,29 €',
      '+0,50 €',
      '0,00 €',
      '31. Dezember 2026',
      '31. Dezember',
      'Donnerstag',
      'D',
      'Dezember 2026',
      '1290 g',
      '1,29 kg',
      '999 g',
      '1 kg',
      '12.900 g',
      '1500 ml',
      '1,5 l',
      '2 × 500 g',
      '1 × 1,5 kg',
      '72,4 kg',
      '72,44 kg',
      '2 Min.',
      '1.850 kcal',
      '25 %',
    ]);
  });

  it('keeps number and unit on one line', () => {
    expect(formatWeight(5)).toBe('5\u00a0g');
  });

  it.each([
    [0, '0 g', '0 g'],
    [0.01, 'under 1 g', 'unter 1 g'],
    [0.999, 'under 1 g', 'unter 1 g'],
    [1, '1 g', '1 g'],
    [1.24, '1 g', '1 g'],
    [1.25, '1.5 g', '1,5 g'],
    [4.74, '4.5 g', '4,5 g'],
    [5, '5 g', '5 g'],
    [5.4, '5 g', '5 g'],
    [5.5, '6 g', '6 g'],
  ])('shows %s g as %s', (grams, en, de) => {
    const plain = (text: string) => text.replaceAll('\u00a0', ' ');
    expect(plain(formatWeight(grams))).toBe(en);
    setLang('de');
    expect(plain(formatWeight(grams))).toBe(de);
    setLang('en');
  });

  it('shows the time in Berlin, in winter and summer', () => {
    expect(formatTime('2026-12-31T23:05:00Z')).toBe('00:05');
    expect(formatTime('2026-07-01T12:30:00Z')).toBe('14:30');
  });

  it('gives Persian digits and the Gregorian calendar', () => {
    setLang('fa');
    // 2026, not the Persian year 1405.
    expect(formatDate(DAY, 'long')).toContain('۲۰۲۶');
    expect(formatNumber(1.5)).toBe('۱٫۵');
    expect(formatKcal(5)).toBe('۵\u00a0kcal');
    expect(formatWeight(5)).toMatch(/^۵/);
  });

  it.each(['en', 'de', 'fa'] as const)('fills number fields that parse back (%s)', (lang) => {
    setLang(lang);
    for (const n of [0, 5, 0.5, 1.125, 12.5, 999.999, 1500, 1500.125, -1.125, 1_000_000]) {
      expect(parseNumber(formatForInput(n), 'decimal')).toBe(n);
    }
  });

  it('keeps six decimals in a number field', () => {
    expect(formatForInput(0.0625)).toBe('0.0625');
    expect(formatForInput(0.000125)).toBe('0.000125');
  });

  it('reads its own numbers back with the space before the unit', () => {
    for (const lang of ['en', 'de'] as const) {
      setLang(lang);
      expect(parseNumber(formatWeight(1290).replace('g', ''), 'decimal')).toBe(1290);
      expect(parseNumber(formatMoney(129).replace('€', ''), 'decimal')).toBe(1.29);
    }
  });

  it('adds a zero only where a field would ask', () => {
    setLang('de');
    expect(formatForInput(1.125)).toBe('1,1250');
    expect(formatForInput(1500)).toBe('1500');
    expect(formatForInput(0.125)).toBe('0,125');
  });
});
