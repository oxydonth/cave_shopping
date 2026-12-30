// The repository's own files and history pass. The list holds a word that is
// nowhere, so this covers the general rules; findings are not printed online,
// because that log is public.
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { scanFile } from '../rules.mjs';
import { parseTerms } from '../terms.mjs';
import { ROOT, SCAN, readConfig, run, sandbox, tempDir, write } from './helpers.mjs';

const nowhere = ['zzq', 'vornak'].join('');
const git = (...args) => run('git', args, { cwd: ROOT, maxBuffer: 1e9 });
const online = process.env.GITHUB_ACTIONS === 'true';

test('every file that is or could be committed', () => {
  const terms = parseTerms(`word: ${nowhere}`);
  const { binaryTypes } = readConfig();
  const list = git('ls-files', '-z', '--cached', '--others', '--exclude-standard');
  assert.equal(list.code, 0, list.stderr);
  const files = list.stdout.split('\0').filter(Boolean);
  assert.ok(files.length > 10);
  const findings = [];
  for (const file of files) {
    let stat;
    try {
      stat = lstatSync(path.join(ROOT, file));
    } catch {
      continue; // deleted but not yet staged
    }
    const link = stat.isSymbolicLink();
    const content = link ? Buffer.from(readlinkSync(path.join(ROOT, file))) : readFileSync(path.join(ROOT, file));
    const result = scanFile({ path: file, mode: link ? '120000' : '100644', content }, { terms, binaryTypes });
    for (const f of result.findings) findings.push(`${file}:${f.line ?? '-'} ${f.rule}`);
  }
  if (online) assert.equal(findings.length, 0, 'findings; run the tests locally to see them');
  else assert.deepEqual(findings, []);
});

test('the history', (t) => {
  // Online the scan step checks the history, with the right identity rules.
  if (online) return t.skip('checked by the scan step');
  if (git('rev-parse', '--is-shallow-repository').stdout.trim() !== 'false') return t.skip('shallow clone');
  const list = write(tempDir(), 'terms.txt', `word: ${nowhere}\n`);
  const env = { ...sandbox().env, CAVE_PRIVACY_TERMS_FILE: list };
  const result = run(process.execPath, [SCAN, 'history', 'HEAD'], { cwd: ROOT, env });
  assert.equal(result.code, 0, result.stderr);
});
