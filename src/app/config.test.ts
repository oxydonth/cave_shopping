import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from './config.ts';

const KEY = 'cave_shopping:config';
const good = { format: 1, release: '1.2.3' };
let store: Map<string, string>;

const reply = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('loadConfig', () => {
  it('fetches, stores and returns', async () => {
    const fetch = reply(good);
    vi.stubGlobal('fetch', fetch);
    expect(await loadConfig()).toEqual(good);
    expect(fetch).toHaveBeenCalledWith('/config.json', expect.objectContaining({ cache: 'no-store' }));
    expect(JSON.parse(store.get(KEY)!)).toEqual(good);
  });

  it.each([
    ['no file', reply('', 404)],
    ['a wrong shape', reply({ release: 1 })],
    ['format 2', reply({ format: 2, release: '2.0.0' })],
    ['no JSON', reply('<html>')],
    ['no server', vi.fn(async () => Promise.reject(new TypeError('offline')))],
  ])('gives null with %s', async (_name, fetch) => {
    vi.stubGlobal('fetch', fetch);
    expect(await loadConfig()).toBeNull();
    expect(store.size).toBe(0);
  });

  it('gives up on a slow server after 3 seconds', async () => {
    const limit = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms / 1000);
      return controller.signal;
    });
    vi.stubGlobal(
      'fetch',
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error()))),
    );
    expect(await loadConfig()).toBeNull();
    expect(limit).toHaveBeenCalledWith(3000);
  });

  it.each([
    ['a bad reply', reply({ format: 2 })],
    ['a stopped server', vi.fn(async () => Promise.reject(new TypeError('offline')))],
  ])('keeps the stored copy through %s', async (_name, fetch) => {
    store.set(KEY, JSON.stringify(good));
    vi.stubGlobal('fetch', fetch);
    expect(await loadConfig()).toEqual(good);
    await settle();
    expect(JSON.parse(store.get(KEY)!)).toEqual(good);
  });

  it('returns the stored copy at once and refreshes it', async () => {
    store.set(KEY, JSON.stringify(good));
    vi.stubGlobal('fetch', reply({ format: 1, release: '1.3.0' }));
    expect(await loadConfig()).toEqual(good);
    await settle();
    expect(JSON.parse(store.get(KEY)!).release).toBe('1.3.0');
  });

  it('works without any storage', async () => {
    vi.stubGlobal('localStorage', undefined);
    vi.stubGlobal('fetch', reply(good));
    expect(await loadConfig()).toEqual(good);
  });
});
