import { describe, expect, it } from 'vitest';
import { ambiguity, normalizeDigits, parseCents, parseNumber } from './digits.ts';

describe('normalizeDigits', () => {
  it('maps Persian and Arabic digits and marks', () => {
    expect(normalizeDigits('۰۱۲۳۴۵۶۷۸۹ ٠١٢٣٤٥٦٧٨٩')).toBe('0123456789 0123456789');
    expect(normalizeDigits('۱٬۵۰۰٫۲۵ g')).toBe('1500.25 g');
    expect(normalizeDigits('۱٬۵۰۰٬۰۰۰')).toBe('1500000');
  });

  it('changes nothing else', () => {
    expect(normalizeDigits('1.500,5 − a٬b ۱٬۵۰ ½')).toBe('1.500,5 − a٬b 1٬50 ½');
  });
});

describe('parseNumber', () => {
  it.each([
    ['0', 0],
    ['007', 7],
    ['0.500', 0.5],
    ['1500.500', 1500.5],
    ['0001.500', 1.5],
    ['1,29', 1.29],
    ['۱٫۲۹', 1.29],
    ['۱٫۵۰۰', 1.5],
    ['1,1250', 1.125],
    ['1.234,5', 1234.5],
    ['1,234.5', 1234.5],
    ['1.500.000', 1_500_000],
    ['۱٬۵۰۰', 1500],
    ['۱٬۵۰۰٫۵', 1500.5],
    ['۱٬۵۰۰.۵۰۰', 1500.5],
    ['۱.۵۰۰٫۲', 1500.2],
    ['1 500', 1500],
    ['1\u00a0500', 1500],
    ['1\u202f500', 1500],
    ['12 500 000', 12_500_000],
    ['1 500,5', 1500.5],
    ['1 500.500', 1500.5],
    [' 1290\u00a0', 1290],
    ['1,29\n', 1.29],
    ['- 5', -5],
    ['\u200e\u2212۳', -3],
    ['-0', 0],
  ])('reads the decimal %j', (text, value) => {
    expect(parseNumber(text, 'decimal')).toBe(value);
    expect(ambiguity(text)).toBeNull();
  });

  it.each([
    '',
    '-',
    'a',
    '1a',
    '1e3',
    '.5',
    '5.',
    '12.34.5',
    '1.50.000',
    '1234.567,5',
    '1,234,5.6.7',
    '1.234,567.8',
    '1٫2٫3',
    '1٬50',
    '1.500٬000',
    '1--2',
    '1 29',
    '1 5',
    '2\n500',
    '2\t500',
    '2\u2009500',
    '1  500',
    '0 500',
    '1500 000',
    '1 50 000',
    '1 500.000,5',
    '1.500 000',
    '1 , 5',
    '9007199254740993',
    '9'.repeat(400),
  ])('refuses %j', (text) => {
    expect(parseNumber(text, 'decimal')).toBeNull();
    expect(parseNumber(text, 'integer')).toBeNull();
    expect(ambiguity(text)).toBeNull();
  });

  it.each([
    ['1.500', [1500, 1.5]],
    ['1,500', [1500, 1.5]],
    ['۱.۵۰۰', [1500, 1.5]],
    ['999,000', [999000, 999]],
    ['-1.500', [-1500, -1.5]],
    ['01.500', [1500, 1.5]],
    ['001,500', [1500, 1.5]],
  ])('does not guess %j', (text, readings) => {
    expect(parseNumber(text, 'decimal')).toBeNull();
    expect(ambiguity(text)).toEqual(readings);
  });

  it('reads integers, grouped or not', () => {
    for (const text of ['1500', '1.500', '1,500', '۱٬۵۰۰', '1 500']) {
      expect(parseNumber(text, 'integer')).toBe(1500);
    }
    expect(parseNumber('1,500,000', 'integer')).toBe(1_500_000);
    for (const text of ['1,5', '0.500', '1.500,000', '۱٫۵۰۰', '1 500,5', '1 29', '01.500']) {
      expect(parseNumber(text, 'integer')).toBeNull();
    }
  });
});

describe('parseCents', () => {
  it.each([
    ['1,29', 129],
    ['۱٫۲۹', 129],
    ['0,5', 50],
    ['3', 300],
    ['1.234,56', 123456],
    ['-0,29', -29],
  ])('reads %j', (text, cents) => {
    expect(parseCents(text)).toBe(cents);
  });

  it.each(['1.500', '1,2900', '0.500', '1 29', 'free', '9'.repeat(20)])('refuses %j', (text) => {
    expect(parseCents(text)).toBeNull();
  });
});
