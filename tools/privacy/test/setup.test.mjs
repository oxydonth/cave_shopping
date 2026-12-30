// The one-time setup, in temporary repositories.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { HOOK_NAMES, hooksProblem, stub } from '../hooks.mjs';
import { makeRepo, run, tempDir, write } from './helpers.mjs';

const fresh = () => makeRepo({ setup: false, commit: false });
const setup = (repo, env = {}, cwd = repo.dir) =>
  run(process.execPath, [path.join(repo.dir, 'tools/privacy/setup.mjs')], { cwd, env: { ...repo.env, ...env } });
const configured = (repo) => repo.git(['config', '--local', '--get', 'core.hooksPath']).stdout.trim();
const hook = (repo, name) => path.join(repo.dir, '.git/hooks', name);

describe('setup', () => {
  test('installs executable hooks and creates a word list only the owner can read', () => {
    const repo = fresh();
    const list = path.join(repo.base, 'config/cave_shopping/private-terms.txt');
    const result = setup(repo, { CAVE_PRIVACY_TERMS_FILE: list });
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /every commit is blocked/);
    for (const name of HOOK_NAMES) {
      assert.equal(readFileSync(hook(repo, name), 'utf8'), stub(name));
      assert.ok(statSync(hook(repo, name)).mode & 0o100);
    }
    assert.equal(configured(repo), path.join(repo.dir, '.git/hooks'));
    assert.equal(hooksProblem(['-C', repo.dir]), null);
    assert.equal(statSync(list).mode & 0o777, 0o600);
    const lines = readFileSync(list, 'utf8').split('\n').filter(Boolean);
    assert.ok(lines.every((line) => line.startsWith('#')));

    // The empty list blocks until it is filled in.
    repo.add('a.txt', 'x\n');
    const commit = repo.git(['commit', '-m', 'x'], { env: { CAVE_PRIVACY_TERMS_FILE: list } });
    assert.notEqual(commit.code, 0);
    assert.match(commit.stderr, /no entries/);
  });

  test('uses the standard place when nothing is set', () => {
    const repo = fresh();
    const env = { CAVE_PRIVACY_TERMS_FILE: '', XDG_CONFIG_HOME: path.join(repo.base, 'xdg') };
    assert.equal(setup(repo, env).code, 0);
    assert.ok(existsSync(path.join(repo.base, 'xdg/cave_shopping/private-terms.txt')));
  });

  test('can be run again, keeps the list and repairs its own hooks', () => {
    const repo = fresh();
    assert.equal(setup(repo).code, 0);
    const list = readFileSync(repo.list, 'utf8');
    writeFileSync(hook(repo, 'pre-push'), `${stub('pre-push')}# old\n`);
    chmodSync(hook(repo, 'pre-commit'), 0o644);
    assert.equal(setup(repo).code, 0);
    assert.equal(hooksProblem(['-C', repo.dir]), null);
    assert.equal(readFileSync(repo.list, 'utf8'), list);
  });

  test('installs into its own repository, wherever it is started from', () => {
    const repo = fresh();
    const elsewhere = tempDir();
    run('git', ['init', '-q', elsewhere], { env: repo.env });
    assert.equal(setup(repo, {}, elsewhere).code, 0);
    assert.equal(configured(repo), path.join(repo.dir, '.git/hooks'));
    assert.ok(!existsSync(path.join(elsewhere, '.git/hooks/pre-commit')));
  });

  test('refuses to overwrite a foreign hook and changes nothing', () => {
    const repo = fresh();
    const foreign = '#!/bin/sh\necho mine\n';
    write(repo.dir, '.git/hooks/commit-msg', foreign);
    const result = setup(repo);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /foreign commit-msg hook/);
    assert.equal(readFileSync(hook(repo, 'commit-msg'), 'utf8'), foreign);
    assert.ok(!existsSync(hook(repo, 'pre-commit')));
    assert.equal(configured(repo), '');
  });

  test('refuses when core.hooksPath already points elsewhere', () => {
    const repo = fresh();
    repo.ok(['config', 'core.hooksPath', '.husky']);
    assert.equal(setup(repo).code, 1);
    assert.equal(configured(repo), '.husky');
    assert.ok(!existsSync(hook(repo, 'pre-commit')));
  });

  test('stops when the Git identity is not on the allowlist, without naming it', () => {
    const stranger = ['some', 'body'].join(' ');
    const address = ['person', 'mail-zz.org'].join('@');
    const cases = [
      (repo) => ({ env: {}, ready: repo.ok(['config', 'user.name', stranger]) }),
      (repo) => ({ env: {}, ready: repo.ok(['config', 'user.email', address]) }),
      () => ({ env: { GIT_COMMITTER_NAME: stranger } }),
      (repo) => ({ env: {}, ready: repo.ok(['config', '--unset', 'user.email']) }),
    ];
    for (const prepare of cases) {
      const repo = fresh();
      const list = path.join(repo.base, 'config/terms.txt');
      const { env } = prepare(repo);
      const result = setup(repo, { ...env, CAVE_PRIVACY_TERMS_FILE: list });
      assert.equal(result.code, 1);
      assert.match(result.stderr, /not on the allowlist[\s\S]*git config user\.name "oxydonth"/);
      assert.ok(!`${result.stdout}${result.stderr}`.includes(stranger));
      assert.ok(!`${result.stdout}${result.stderr}`.includes(address));
      assert.ok(!existsSync(hook(repo, 'pre-commit')));
      assert.ok(!existsSync(list));
      assert.equal(configured(repo), '');
    }
  });

  test('refuses a word list inside the repository', () => {
    const repo = fresh();
    const inside = path.join(repo.dir, 'private-terms.txt');
    const result = setup(repo, { CAVE_PRIVACY_TERMS_FILE: inside });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /inside the repository/);
    assert.ok(!existsSync(inside));
    assert.ok(!existsSync(hook(repo, 'pre-commit')));
  });

  test('from a second worktree installs into the shared folder', () => {
    const repo = makeRepo({ setup: false });
    const other = path.join(repo.base, 'other');
    repo.ok(['worktree', 'add', '-q', '-b', 'side', other]);
    const result = run(process.execPath, [path.join(other, 'tools/privacy/setup.mjs')], { cwd: other, env: repo.env });
    assert.equal(result.code, 0, result.stderr);
    assert.equal(configured(repo), path.join(repo.dir, '.git/hooks'));
    assert.equal(hooksProblem(['-C', other]), null);
  });
});
