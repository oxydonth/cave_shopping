import { describe, expect, it } from 'vitest';
import { contentType, headersFor, readRules, type HeaderRule } from './static.ts';

const rules: HeaderRule[] = [
  { match: '/*', headers: { 'X-One': 'all', 'Cache-Control': 'first' } },
  { match: '/sw.js', headers: { 'cache-control': 'exact' } },
  { match: '/assets/*', headers: { 'Cache-Control': 'prefix' } },
];

describe('header rules', () => {
  it('matches an exact path only itself', () => {
    expect(headersFor(rules, '/sw.js')).toEqual({ 'X-One': 'all', 'cache-control': 'exact' });
    expect(headersFor(rules, '/sw.js.map')['Cache-Control']).toBe('first');
  });

  it('matches a prefix', () => {
    expect(headersFor(rules, '/assets/a.js')['Cache-Control']).toBe('prefix');
    expect(headersFor(rules, '/assets')['Cache-Control']).toBe('first');
  });

  it('applies two matching rules in file order, the later one winning', () => {
    const twice = [...rules, { match: '/assets/a.js', headers: { 'Cache-Control': 'last' } }];
    expect(headersFor(twice, '/assets/a.js')).toEqual({ 'X-One': 'all', 'Cache-Control': 'last' });
  });

  it('gives nothing without a match', () => {
    expect(headersFor(rules.slice(1), '/other')).toEqual({});
  });

  it('reads the shipped file', () => {
    const shipped = readRules(new URL('./headers.json', import.meta.url).pathname);
    expect(headersFor(shipped, '/config.json')['Cache-Control']).toBe('no-store');
    expect(headersFor(shipped, '/')['Content-Security-Policy']).toContain("default-src 'self'");
  });

  it('knows the types that browsers insist on', () => {
    expect(contentType('a.wasm')).toBe('application/wasm');
    expect(contentType('manifest.webmanifest')).toBe('application/manifest+json');
  });
});
