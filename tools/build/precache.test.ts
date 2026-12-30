import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { stampPrecache } from './precache.ts';

it('gives index.html, and nothing else, a new revision when only the headers change', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'caveshop-precache-'));
  writeFileSync(path.join(folder, 'index.html'), 'page');
  writeFileSync(path.join(folder, 'a.png'), 'picture');
  const entries = [
    { url: 'index.html', revision: '1', size: 4 },
    { url: 'a.png', revision: '2', size: 7 },
  ];
  const before = stampPrecache(entries, folder, Buffer.from('one'));
  const after = stampPrecache(entries, folder, Buffer.from('two'));
  expect(after[0]!.revision).not.toBe(before[0]!.revision);
  expect(after[0]!.integrity).toBe(before[0]!.integrity);
  expect(after[1]).toEqual({ ...entries[1], integrity: expect.stringMatching(/^sha384-/) });
});
