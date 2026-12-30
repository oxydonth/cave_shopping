// The shape of the online workflow. Read as text: there is no YAML parser here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from './helpers.mjs';

const text = readFileSync(path.join(ROOT, '.github/workflows/privacy.yml'), 'utf8');
const code = text.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');

test('events: pushes, pull requests and workflow_call, nothing a stranger can trigger at will', () => {
  const on = /\non:\n([\s\S]*?)\n\S/.exec(`\n${code}`)[1];
  const events = [...on.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);
  assert.deepEqual(events, ['push', 'pull_request', 'workflow_call']);
  assert.match(on, /types: \[opened, synchronize, reopened, edited\]/);
  assert.doesNotMatch(code, /paths(-ignore)?:|branches(-ignore)?:|concurrency:|cancel-in-progress|continue-on-error|always\(\)/);
});

test('read-only, time limit, pinned actions, full history', () => {
  assert.match(code, /\npermissions:\n {2}contents: read\n/);
  assert.equal(code.match(/permissions:/g).length, 1);
  assert.doesNotMatch(code, /: write/);
  assert.match(code, /timeout-minutes: \d+/);
  const uses = [...code.matchAll(/uses: (\S+)(.*)/g)];
  assert.ok(uses.length >= 2);
  for (const [, action, comment] of uses) {
    assert.match(action, /@[0-9a-f]{40}$/);
    assert.match(comment, /# v\d+\.\d+\.\d+/);
  }
  assert.match(code, /fetch-depth: 0/);
});

test('the secret reaches the scan step only, and no event text reaches a shell', () => {
  assert.equal(code.match(/secrets\.PRIVACY_TERMS/g).length, 1);
  assert.match(code, /env:\n {10}PRIVACY_TERMS: \$\{\{ secrets\.PRIVACY_TERMS \}\}\n {8}run: node tools\/privacy\/scan\.mjs event\n/);
  for (const [, run] of code.matchAll(/run: (.*)/g)) assert.doesNotMatch(run, /\$\{\{|^\|/);
});
