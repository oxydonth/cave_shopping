// Without a page: pure packages' tests, workers and plain Node.
import { expect, it } from 'vitest';
import { getLang, isolate, setLang } from './lang.ts';

it('is English until set, then the last value set', () => {
  expect(typeof document).toBe('undefined');
  expect(getLang()).toBe('en');
  setLang('de');
  expect(getLang()).toBe('de');
});

it('isolates', () => {
  expect(isolate('a')).toBe('\u2068a\u2069');
});
