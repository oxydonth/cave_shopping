// Shared by the tests of the Claude Code rule.
import assert from 'node:assert/strict';
import path from 'node:path';
import { WORD, makeRepo, png, run } from './helpers.mjs';

export let hooked;
export let fresh;

/** The two repositories of these tests. Call it from before(). */
export function makeGuardRepos() {
  hooked = makeRepo();
  fresh = makeRepo({ setup: false, commit: false });
  hooked.ok(['config', 'alias.ci', 'commit --no-verify']);
  hooked.ok(['config', 'alias.st', 'status -s']);
  hooked.ok(['config', 'alias.sh', '!git push --no-verify']);
  hooked.write('clean.md', 'harmless\n');
  hooked.write('leak.md', `about ${WORD}\n`);
  hooked.write('dot.png', png());
  hooked.write('pack.zip', 'x');
}

export function guard(command, { repo = hooked, tool = 'Bash', input, env = {}, cwd } = {}) {
  const payload = { tool_name: tool, tool_input: input ?? { command }, cwd: cwd ?? repo.dir };
  return run(process.execPath, [path.join(repo.dir, 'tools/privacy/claude-guard.mjs')], {
    cwd: repo.dir,
    env: { ...repo.env, ...env },
    input: JSON.stringify(payload),
  });
}

export function assertRefused(command, options, pattern = /^privacy rule: refused: /) {
  const result = guard(command, options);
  assert.equal(result.code, 2, `not refused: ${command}\n${result.stderr}`);
  assert.match(result.stderr, pattern);
  assert.equal(result.stdout, '');
  return result;
}

export function assertAllowed(command, options) {
  const result = guard(command, options);
  assert.equal(result.code, 0, `refused: ${command}\n${result.stderr}`);
  // No output: the rule objects to nothing, it does not approve anything.
  assert.equal(result.stdout + result.stderr, '');
}
