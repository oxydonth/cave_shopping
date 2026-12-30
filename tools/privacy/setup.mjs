// One-time setup: installs the hooks and creates an empty word list.
// Run with `npm run setup`. Safe to run again.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOOK_NAMES, MARKER, gitLine, stub } from './hooks.mjs';
import { PrivacyError, assertOutside, loadTerms, termsPath } from './terms.mjs';

const TEMPLATE = `# Private word list of the privacy check. This file stays outside the repository.
# One entry per line. Text after # is a comment.
#
#   word: <a name, or another word that must never be published>
#         First and last names each as an entry of their own.
#   place: <a town, district or street>
#         A street without its "straße" ending, unless fewer than six characters
#         would remain.
#   target: <a real daily calorie target, digits only>
#   except: <a longer phrase in which a listed word is harmless>
#
# Entries shorter than six characters match whole words only, so list forms such
# as a genitive separately. Write umlauts as umlauts: that also covers ae and a.
# Until this file has at least one word, place or target, every commit is blocked.
`;

/** Commits here must carry an allowed name and address. Neither is printed. */
function checkIdentity(root) {
  let authors;
  try {
    ({ authors } = JSON.parse(readFileSync(path.join(root, 'tools/privacy/config.json'), 'utf8')));
  } catch {
    throw new PrivacyError('config.json cannot be read');
  }
  for (const who of ['AUTHOR', 'COMMITTER']) {
    const ident = /^(.*?) ?<(.*)> \d+ [+-]\d+$/.exec(gitLine(['-C', root, 'var', `GIT_${who}_IDENT`]) ?? '');
    if (!ident || !authors.some((a) => a.name === ident[1] && a.email === ident[2])) {
      const [alias] = authors;
      throw new PrivacyError(
        `the ${who.toLowerCase()} Git would use here is not on the allowlist, so every commit would be blocked. ` +
          `Nothing was changed. Run these, then npm run setup again:\n` +
          `  git config user.name "${alias.name}"\n  git config user.email "${alias.email}"\n` +
          'If it stays, unset GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL, GIT_COMMITTER_NAME and GIT_COMMITTER_EMAIL.',
      );
    }
  }
}

function main() {
  // Always the repository this script lives in, wherever it is started from.
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const git = (...args) => gitLine(['-C', root, ...args]);
  const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
  const top = git('rev-parse', '--show-toplevel');
  if (!common || !top) throw new PrivacyError('not inside a Git checkout');
  const hooks = path.join(common, 'hooks');

  // Look at everything first, so that a refusal changes nothing.
  checkIdentity(root);
  const configured = git('config', '--local', '--get', 'core.hooksPath');
  if (configured && path.resolve(top, configured) !== hooks) {
    throw new PrivacyError('core.hooksPath already points to other hooks; remove that setting yourself first');
  }
  for (const name of HOOK_NAMES) {
    const file = path.join(hooks, name);
    if (existsSync(file) && !readFileSync(file, 'utf8').includes(MARKER)) {
      throw new PrivacyError(`a foreign ${name} hook exists; move it away yourself first`);
    }
  }
  const list = termsPath();
  const inside = [root, top, common, ...(git('worktree', 'list', '--porcelain') ?? '')
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length))];
  assertOutside(list, inside);

  mkdirSync(hooks, { recursive: true });
  for (const name of HOOK_NAMES) {
    const file = path.join(hooks, name);
    writeFileSync(`${file}.new`, stub(name), { mode: 0o755 });
    chmodSync(`${file}.new`, 0o755);
    renameSync(`${file}.new`, file);
  }
  if (git('config', '--local', 'core.hooksPath', hooks) === null) {
    throw new PrivacyError('could not set core.hooksPath');
  }
  console.log('Hooks installed for this repository and all its worktrees.');

  if (!existsSync(list)) {
    mkdirSync(path.dirname(list), { recursive: true, mode: 0o700 });
    writeFileSync(list, TEMPLATE, { mode: 0o600, flag: 'wx' });
    chmodSync(list, 0o600);
    console.log(`Created an empty word list: ${list}`);
  } else {
    console.log(`Word list kept: ${list}`);
    if (statSync(list).mode & 0o077) console.log('Others can read it. Run chmod 600 on it.');
  }
  try {
    loadTerms({ forbidden: inside });
    console.log('The word list is readable.');
  } catch (error) {
    console.log(`Still to do: ${error.message}. Until then every commit is blocked.`);
  }
}

try {
  main();
} catch (error) {
  console.error(`setup: ${error instanceof PrivacyError ? error.message : `failed (${error.code ?? error.name})`}`);
  process.exitCode = 1;
}
