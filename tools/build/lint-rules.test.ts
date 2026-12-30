// The lint rules that enforce the shared contracts.
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: fileURLToPath(new URL('../../', import.meta.url)) });

async function reports(code: string, filePath: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath });
  return result!.messages.filter((m) => m.ruleId?.startsWith('no-restricted')).length;
}

const pure = ['domain', 'logic', 'prices', 'optimiser', 'inventory', 'own-recipes', 'progress'];
const impure = [
  "void fetch('/x');",
  "void window.fetch('/x');",
  "localStorage.getItem('x');",
  "sessionStorage.getItem('x');",
  "indexedDB.open('x');",
  "globalThis.localStorage.getItem('x');",
  'Math.random();',
  'Date.now();',
  'new Date();',
  'Date();',
];
const iso = "new Date(0).toISOString(); new Date(0)['toISOString']();";
const network = [
  "void fetch('/x');",
  'new XMLHttpRequest();',
  "new WebSocket('/x');",
  "new EventSource('/x');",
  "void self.fetch('/x');",
];

describe('lint rules', () => {
  it.each(pure)('keeps src/%s pure', async (folder) => {
    for (const code of impure) expect(await reports(code, `src/${folder}/a.ts`), code).toBeGreaterThan(0);
    expect(await reports('new Date(0); Date.UTC(2027, 0, 1);', `src/${folder}/a.ts`)).toBe(0);
  });

  it.each([
    'src/app/a.tsx',
    'src/domain/a.ts',
    'src/sync/a.ts',
    'src/app/config.ts',
    'src/optimiser/worker.ts',
  ])('bans toISOString in %s', async (file) => {
    expect(await reports(iso, file)).toBe(2);
  });

  it.each(['src/app/a.ts', 'src/ui/progress/a.tsx', 'src/barcode/a.ts'])(
    'keeps the network out of %s',
    async (file) => {
      for (const code of network) expect(await reports(code, file), code).toBeGreaterThan(0);
      expect(await reports("localStorage.getItem('x'); new Date();", file)).toBe(0);
    },
  );

  it.each(['src/sync/engine.ts', 'src/app/config.ts'])('lets %s use the network', async (file) => {
    for (const code of network) expect(await reports(code, file), code).toBe(0);
  });

  it('lets the optimiser worker read the clock, and nothing else', async () => {
    const file = 'src/optimiser/worker.ts';
    expect(await reports('Date.now(); new Date();', file)).toBe(0);
    expect(await reports('Math.random();', file)).toBe(1);
    expect(await reports("void fetch('/x');", file)).toBeGreaterThan(0);
  });
});
