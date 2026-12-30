import { afterEach, describe, expect, it, vi } from 'vitest';
import * as format from './format.ts';
import { english, t } from './index.ts';
import * as lang from './lang.ts';
import { createTranslator } from './translate.ts';

const source = {
  'x.hello': 'Hello {name}',
  'x.only': 'Only in English',
  'x.items.one': '{count} item in {list}',
  'x.items.other': '{count} items in {list}',
  'x.year': 'Year {year}',
};
const { t: fake, tn } = createTranslator(source, {
  fa: { 'x.hello': 'salam {name}', 'x.items.one': '{count} chiz', 'x.items.other': '{count} chizha' },
});

const inFa = () => vi.spyOn(lang, 'getLang').mockReturnValue('fa');
afterEach(() => vi.restoreAllMocks());

describe('t and tn', () => {
  it('translates, and shows English for a missing key', () => {
    inFa();
    expect(fake('x.hello', { name: 'A' })).toBe('salam \u2068A\u2069');
    expect(fake('x.only')).toBe('Only in English');
  });

  it('isolates text parameters in every language', () => {
    expect(fake('x.hello', { name: 'A' })).toBe('Hello \u2068A\u2069');
    expect(fake('x.year', { year: '2027' })).toBe('Year \u20682027\u2069');
  });

  it('formats numbers', () => {
    const formatNumber = vi.spyOn(format, 'formatNumber');
    expect(fake('x.year', { year: 2027 })).toBe('Year 2,027');
    expect(formatNumber).toHaveBeenCalledWith(2027);
  });

  it('picks the plural from the raw count', () => {
    expect(tn('x.items', 1, { list: 'L' })).toBe('1 item in \u2068L\u2069');
    expect(tn('x.items', 1500, { list: 'L' })).toBe('1,500 items in \u2068L\u2069');
    inFa();
    // Persian counts 0 as "one".
    expect(tn('x.items', 0)).toContain('chiz');
    expect(tn('x.items', 0)).not.toContain('chizha');
  });

  it('shows the app in English', () => {
    expect(t('app.more')).toBe(english['app.more']);
  });
});
