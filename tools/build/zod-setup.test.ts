// zod tries `new Function` when a schema is defined, so the setup has to run first.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('../../src/', import.meta.url));
const entries = (readdirSync(src, { recursive: true }) as string[]).filter((file) =>
  /(^|[\\/])(main\.tsx|worker\.ts)$/.test(file),
);

export function firstImport(source: string): string | undefined {
  const file = ts.createSourceFile('a.tsx', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const first = file.statements.find(ts.isImportDeclaration);
  return first && (first.moduleSpecifier as ts.StringLiteral).text;
}

describe('zod-setup', () => {
  it('finds the entries', () => {
    expect(entries).toContain(path.join('app', 'main.tsx'));
  });

  it.each(entries)('is the first import of src/%s', (entry) => {
    const found = firstImport(readFileSync(path.join(src, entry), 'utf8'));
    expect(path.resolve(src, path.dirname(entry), found ?? '')).toBe(path.join(src, 'app', 'zod-setup.ts'));
  });

  it('notices another import before it', () => {
    expect(firstImport("import { z } from 'zod';\nimport './zod-setup.ts';")).toBe('zod');
  });
});
