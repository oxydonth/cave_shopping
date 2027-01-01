// A database keeps the name and SHA-256 of each migration it has run, and an update stops at a
// changed file (WP-16). So a migration that is on main is never edited or removed: a change is a
// new file.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = fileURLToPath(new URL('..', import.meta.url));

const git = (repo: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const has = (repo: string, ref: string): boolean => {
  try {
    git(repo, 'rev-parse', '--verify', '--quiet', ref);
    return true;
  } catch {
    return false;
  }
};

/**
 * The migrations that are no longer as main held them where this work left it, removed ones
 * included. On main itself: as main held them `before` the push, or without that as the commit
 * before does. A `before` that is not here, as after a forced push, is an error. The files count,
 * committed or not.
 */
function changedSinceMain(repo: string, before?: string): string[] {
  const mains = ['origin/main', 'main'].filter((ref) => has(repo, ref));
  if (mains.length === 0) throw new Error('main is not here: this check needs the whole history');
  let base = git(repo, 'merge-base', 'HEAD', ...mains);
  if (base === git(repo, 'rev-parse', 'HEAD')) {
    // All zeros: the push made the branch, so there was no commit before it.
    const pushed = before && !/^0+$/.test(before) ? before : undefined;
    if (pushed && !has(repo, `${pushed}^{commit}`))
      throw new Error(`the commit before the push is not here, as after a forced push: ${pushed}`);
    base = pushed ?? 'HEAD^';
  }
  // Without rename detection a renamed file is a removed one. `a`: all but added ones.
  const files = git(repo, 'diff', '--name-only', '--no-renames', '--diff-filter=a', base, '--', '*.sql');
  return files.split('\n').filter((file) => /^server\/migrations\/\d{12}_[^/]+\.sql$/.test(file));
}

// A copy without its history, as on a test computer, has nothing to compare with; CI always has it.
describe.skipIf(!existsSync(join(here, '.git')) && !process.env.CI)('migrations on main', () => {
  it('are neither changed nor removed', () => {
    expect(changedSinceMain(here, process.env.BEFORE_PUSH)).toEqual([]);
  });

  it('are found when changed, removed or renamed, on a branch and on main; new ones are not', () => {
    const repo = mkdtempSync(join(tmpdir(), 'migrations-'));
    const run = (...args: string[]) =>
      git(repo, '-c', 'user.name=test', '-c', 'user.email=test', '-c', 'core.hooksPath=/dev/null', ...args);
    const file = (n: number) => `server/migrations/20261231090${n}_wp5_part.sql`;
    const write = (n: number, text: string) => writeFileSync(join(repo, file(n)), text);
    const commit = () => {
      run('add', '-A');
      run('commit', '--no-gpg-sign', '-qm', 'step');
    };
    try {
      run('init', '-q', '-b', 'main');
      mkdirSync(join(repo, 'server/migrations'), { recursive: true });
      for (const n of [0, 1, 2]) write(n, `select ${n};\n`);
      commit();
      write(3, 'select 3;\n');
      commit();
      expect(changedSinceMain(repo)).toEqual([]);

      run('switch', '-qc', 'work');
      write(4, 'select 4;\n');
      commit();
      write(4, 'select 44;\n');
      expect(changedSinceMain(repo)).toEqual([]);
      // Main going on without this branch is no change of the branch.
      run('stash');
      run('switch', '-q', 'main');
      write(3, 'select 33;\n');
      commit();
      run('switch', '-q', 'work');
      expect(changedSinceMain(repo)).toEqual([]);

      write(0, 'select 10;\n');
      commit();
      rmSync(join(repo, file(1)));
      run('mv', file(2), file(5));
      expect(changedSinceMain(repo)).toEqual([file(0), file(1), file(2)]);

      run('checkout', '-qf', 'main');
      expect(changedSinceMain(repo)).toEqual([file(3)]);

      // One push of two commits: the edit is not in the last one.
      const before = run('rev-parse', 'HEAD');
      write(0, 'select 100;\n');
      commit();
      write(6, 'select 6;\n');
      commit();
      expect(changedSinceMain(repo)).toEqual([]);
      expect(changedSinceMain(repo, before)).toEqual([file(0)]);
      expect(changedSinceMain(repo, '0'.repeat(40))).toEqual([]);
      // A forced push took that commit away: nothing says what main held.
      expect(() => changedSinceMain(repo, '1'.repeat(40))).toThrow('forced push');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
