// The Claude Code rule: hooks must be installed, and the registered command.
import assert from 'node:assert/strict';
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { before, describe, test } from 'node:test';
import { ROOT, makeRepo, run, tempDir } from './helpers.mjs';
import { assertAllowed, assertRefused, guard, hooked, fresh, makeGuardRepos } from './guard-helpers.mjs';

before(makeGuardRepos);

describe('hooks must be installed', () => {
  test('a fresh clone refuses commit and push, and nothing else', () => {
    for (const command of ['git commit -m x', 'git push']) {
      assertRefused(command, { repo: fresh }, /hooks are not installed.*npm run setup/);
      assertAllowed(command);
    }
    for (const command of ['git status', 'git add -A', 'npm run setup', 'ls']) assertAllowed(command, { repo: fresh });
  });

  test('merging and pushing main work with the hooks, merging on GitHub does not', () => {
    assertAllowed('git merge --no-ff side');
    assertAllowed('git push origin main');
    assertAllowed('git push origin side:main');
    assertRefused('git push --no-verify origin side:main', undefined, /--no-verify/);
    assertRefused('git push origin side:main', { repo: fresh }, /hooks are not installed/);
    assertRefused('git merge --no-verify side', undefined, /--no-verify/);
    assertRefused('gh pr merge 1 --merge', undefined, /no hook sees/);
    assertRefused('git push origin main', { repo: fresh }, /hooks are not installed/);
  });

  test('the repository the command is aimed at counts', () => {
    assertRefused(`git -C '${fresh.dir}' commit -m x`);
    assertRefused(`cd '${fresh.dir}' && git commit -m x`);
    assertRefused(`git --git-dir='${fresh.dir}/.git' commit -m x`);
    assertAllowed(`git -C '${hooked.dir}' commit -m x`, { repo: fresh });
    assertAllowed(`cd '${hooked.dir}' && git commit -m x`, { repo: fresh });
    assertRefused('cd "$SOMEWHERE" && git commit -m x', undefined, /cannot tell which repository/);
    assertRefused('git -C "$SOMEWHERE" push', undefined, /cannot tell which repository/);
    assertRefused('git push', { cwd: tempDir() });
  });

  test('a changed, outdated or non-executable hook counts as missing', () => {
    const repo = makeRepo({ commit: false });
    const hook = path.join(repo.dir, '.git/hooks/pre-push');
    const good = readFileSync(hook, 'utf8');
    assertAllowed('git push', { repo });
    writeFileSync(hook, '#!/bin/sh\nexit 0\n');
    assertRefused('git push', { repo }, /hooks are not installed/);
    writeFileSync(hook, good);
    chmodSync(hook, 0o644);
    assertRefused('git push', { repo }, /hooks are not installed/);
    chmodSync(hook, 0o755);
    repo.ok(['config', 'core.hooksPath', '.git/hooks']);
    assertRefused('git push', { repo }, /hooks are not installed/);
  });

  test('other tools that run commands', () => {
    assertRefused('git push --no-verify', { tool: 'Monitor' });
    assertRefused('git push --no-verify', { tool: 'mcp__terminal__run_in_terminal' });
    assertRefused('git push', { input: { command: 'git push', tab_id: '1' }, tool: 'mcp__terminal__run_in_terminal' });
    assertAllowed('git push', { tool: 'mcp__terminal__run_in_terminal' });
    assertAllowed('', { tool: 'Monitor', input: { ws: { url: 'wss://events.example.com' } } });
    assertRefused('', { input: {} });
  });
});

describe('the registered command fails closed', () => {
  const settings = () => JSON.parse(readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'));
  const hook = () => settings().hooks.PreToolUse[0].hooks[0];

  /** Runs the command of settings.json the way Claude Code does: in a shell. */
  function registered(repo, command, env = {}) {
    return run('/bin/sh', ['-c', hook().command], {
      cwd: repo.dir,
      env: { ...repo.env, CLAUDE_PROJECT_DIR: repo.dir, ...env },
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repo.dir }),
    });
  }

  test('settings', () => {
    const [group] = settings().hooks.PreToolUse;
    for (const tool of ['Bash', 'Monitor', 'mcp__terminal__run_in_terminal']) assert.ok(group.matcher.split('|').includes(tool));
    assert.equal(hook().type, 'command');
    assert.equal(hook().onFailure, 'block');
    assert.ok(hook().timeout <= 60);
    assert.ok(!hook().async);
  });

  test('harmless passes, refused is exit 2, also from a subfolder', () => {
    const repo = makeRepo();
    mkdirSync(path.join(repo.dir, 'docs'));
    for (const env of [{}, { CLAUDE_PROJECT_DIR: path.join(repo.dir, 'docs') }]) {
      assert.equal(registered(repo, 'ls', env).code, 0);
      assert.equal(registered(repo, 'git push --no-verify', env).code, 2);
    }
  });

  test('a guard that crashes, is missing or is empty still blocks', () => {
    const repo = makeRepo();
    const file = (name) => path.join(repo.dir, 'tools/privacy', name);
    const original = (name) => cpSync(path.join(ROOT, 'tools/privacy', name), file(name));

    writeFileSync(file('claude-guard.mjs'), 'this is not JavaScript {{{');
    assert.equal(registered(repo, 'ls').code, 2);
    writeFileSync(file('claude-guard.mjs'), 'throw new Error("boom");');
    assert.equal(registered(repo, 'ls').code, 2);
    writeFileSync(file('claude-guard.mjs'), '');
    assert.equal(registered(repo, 'ls').code, 2);
    rmSync(file('claude-guard.mjs'));
    const gone = registered(repo, 'ls');
    assert.equal(gone.code, 2);
    // Said in one line, with the way out.
    assert.match(gone.stderr, /^privacy rule: refused: this checkout has no tools\/privacy\/claude-guard\.mjs\..*git switch.*\n$/);
    original('claude-guard.mjs');
    assert.equal(registered(repo, 'ls').code, 0);

    rmSync(file('hooks.mjs'));
    assert.equal(registered(repo, 'ls').code, 2);
    original('hooks.mjs');

    writeFileSync(file('rules.mjs'), 'broken {{{');
    assert.equal(registered(repo, 'gh pr comment 1 --body hi').code, 2);
    assert.equal(registered(repo, 'ls').code, 0);
  });

  test('bad input blocks', () => {
    for (const input of ['', 'not json', 'null', '{}']) {
      const result = run(process.execPath, [path.join(hooked.dir, 'tools/privacy/claude-guard.mjs')], { input, env: hooked.env });
      assert.equal(result.code, 2, JSON.stringify(input));
    }
  });

  test('no Node, no Git or no checkout blocks', () => {
    const repo = makeRepo();
    const bin = tempDir('bin');
    symlinkSync(run('which', ['git']).stdout.trim(), path.join(bin, 'git'));
    assert.equal(registered(repo, 'ls', { PATH: bin }).code, 2);
    assert.equal(registered(repo, 'ls', { PATH: tempDir('empty') }).code, 2);
    assert.equal(registered(repo, 'ls', { CLAUDE_PROJECT_DIR: tempDir('nowhere') }).code, 2);
  });
});
