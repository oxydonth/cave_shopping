// What an installed hook looks like, and whether it is installed. Shared by
// setup.mjs and the Claude Code rule.
import { spawnSync } from 'node:child_process';
import { accessSync, constants, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

export const MARKER = '# cave_shopping privacy hook, written by tools/privacy/setup.mjs';

const COMMANDS = {
  'pre-commit': 'staged',
  // A merge without conflicts runs this one instead of pre-commit.
  'pre-merge-commit': 'staged',
  'commit-msg': 'message "$1"',
  'pre-push': 'push "$1" "$2"',
};

export const HOOK_NAMES = Object.keys(COMMANDS);

export const stub = (name) => `#!/bin/sh
${MARKER}
top=$(git rev-parse --show-toplevel) || { echo "privacy: no checkout found; blocked" >&2; exit 1; }
scan="$top/tools/privacy/scan.mjs"
[ -s "$scan" ] || { echo "privacy: this checkout has no scanner; blocked" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "privacy: Node is not on the PATH; blocked" >&2; exit 1; }
exec node "$scan" ${COMMANDS[name]}
`;

/** Runs git and returns trimmed output, or null when it fails. */
export function gitLine(args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.replace(/\n$/, '') : null;
}

const real = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

/**
 * `where` is the Git options that select the repository, such as ['-C', dir].
 * Returns null when all hooks are in place, else what is wrong.
 */
export function hooksProblem(where) {
  const common = gitLine([...where, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (!common) return 'not a Git repository';
  const expected = path.join(common, 'hooks');
  const configured = gitLine([...where, 'config', '--get', 'core.hooksPath']);
  if (!configured) return 'core.hooksPath is not set';
  if (!path.isAbsolute(configured) || real(configured) !== real(expected)) return 'core.hooksPath points elsewhere';
  for (const name of HOOK_NAMES) {
    const file = path.join(expected, name);
    try {
      accessSync(file, constants.X_OK);
      if (readFileSync(file, 'utf8') !== stub(name)) return `the ${name} hook is not the current one`;
    } catch {
      return `the ${name} hook is missing or not executable`;
    }
  }
  return null;
}
