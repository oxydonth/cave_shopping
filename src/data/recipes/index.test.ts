import { describe, expect, it } from 'vitest';
import type { Recipe } from '../../domain/types.ts';
import checkSource from './check.ts?raw';
import { collect } from './index.ts';
import indexSource from './index.ts?raw';

const named = (id: string) => ({ id }) as Recipe;

describe('index', () => {
  it('sorts by id', () => {
    const all = collect({ './german/b.ts': named('b'), './quick/a.ts': named('a') });
    expect([...all.keys()]).toEqual(['a', 'b']);
  });

  it('refuses an id that is not its file name, and a second one', () => {
    expect(() => collect({ './german/a.ts': named('b') })).toThrow(/a\.ts/);
    expect(() => collect({ './german/a.ts': named('a'), './quick/a.ts': named('a') })).toThrow(/Two/);
  });

  it('bundles neither the table nor the tools', () => {
    for (const source of [checkSource, indexSource])
      expect(source).not.toMatch(/from '\.\/(test|tools)\/|import\([^)]*(test|tools)\//);
    expect(indexSource).toContain("['./german/*.ts', './persian/*.ts', './quick/*.ts']");
  });
});
