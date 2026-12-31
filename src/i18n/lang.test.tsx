import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const KEY = 'cave_shopping:lang';

/** A fresh module, as after a reload. */
const load = () => import('./lang.ts');
const phone = (...languages: string[]) => vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('takes the first offered language of the phone', async () => {
  phone('fr-FR', 'fa-IR', 'de-AT', 'en-US');
  expect((await load()).getLang()).toBe('de');
});

it('is English if the phone offers nothing known', async () => {
  phone('fa-IR', 'fr');
  expect((await load()).getLang()).toBe('en');
});

it('keeps the choice across a reload, before the language of the phone', async () => {
  phone('en-GB');
  (await load()).setLang('de');
  expect(localStorage.getItem(KEY)).toBe('de');
  vi.resetModules();
  expect((await load()).getLang()).toBe('de');
});

it('ignores a stored value that is no language', async () => {
  phone('de');
  localStorage.setItem(KEY, 'xx');
  expect((await load()).getLang()).toBe('de');
});

it('sets the language and direction of the page', async () => {
  const { setLang } = await load();
  setLang('fa');
  expect([document.documentElement.lang, document.documentElement.dir]).toEqual(['fa', 'rtl']);
  setLang('de');
  expect([document.documentElement.lang, document.documentElement.dir]).toEqual(['de', 'ltr']);
});

it('tells components about a change', async () => {
  phone('en');
  const { setLang, useLang } = await load();
  const { result } = renderHook(() => useLang());
  expect(result.current).toBe('en');
  act(() => setLang('de'));
  expect(result.current).toBe('de');
});

it('works where storage is blocked', async () => {
  phone('en');
  const blocked = () => {
    throw new Error('blocked');
  };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
  const { getLang, setLang } = await load();
  expect(getLang()).toBe('en');
  setLang('de');
  expect(getLang()).toBe('de');
});
