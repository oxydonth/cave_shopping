// End to end, pushing to a bare remote.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  SHORT, SKIP, WORD, assertBlocked, assertPassed, clean, mail, makeRepo, planted, pushBlocked, remoteHas, run, sneak, write,
} from './helpers.mjs';

describe('before the push', () => {
  test('a leak that was added and then removed', () => {
    const repo = makeRepo();
    const added = sneak(repo, 'a.txt', planted);
    sneak(repo, 'a.txt', clean);
    pushBlocked(repo, [], [`commit ${added} a.txt:1 private-word`], WORD);
  });

  test('the same history without the leak passes', () => {
    const repo = makeRepo();
    sneak(repo, 'a.txt', clean);
    sneak(repo, 'a.txt', `${clean}more\n`);
    assertPassed(repo.git(['push']));
  });

  test('a leak that exists only in a merge commit', () => {
    const repo = makeRepo();
    repo.ok(['switch', '-q', '-c', 'side']);
    sneak(repo, 'b.txt', clean);
    repo.ok(['switch', '-q', 'main']);
    sneak(repo, 'c.txt', clean);
    repo.ok(['merge', '-q', '--no-commit', '--no-ff', 'side']);
    const merge = sneak(repo, 'merged.txt', planted, 'merge side');
    pushBlocked(repo, [], [`commit ${merge} merged.txt:1 private-word`], WORD);
    repo.add('merged.txt', clean);
    repo.ok(['commit', '-q', '--amend', '--no-edit', SKIP]);
    assertPassed(repo.git(['push']));
  });

  test('a leak in the first commit of a repository', () => {
    const repo = makeRepo({ commit: false });
    const first = sneak(repo, 'a.txt', planted);
    pushBlocked(repo, ['-u', 'origin', 'main'], [`commit ${first} a.txt:1 private-word`], WORD);
    assert.equal(remoteHas(repo, 'main'), false);
    repo.add('a.txt', clean);
    repo.ok(['commit', '-q', '--amend', '--no-edit', SKIP]);
    assertPassed(repo.git(['push', '-u', 'origin', 'main']));
  });

  test('message and author of a commit made without the hooks', () => {
    const repo = makeRepo();
    repo.add('a.txt', clean);
    const address = mail('owner');
    repo.ok(['commit', '-q', SKIP, '-m', `subject\n\nfor ${WORD}`, `--author=Some ${WORD} <${address}>`]);
    const id = repo.short();
    pushBlocked(
      repo,
      [],
      [
        `commit ${id} author identity`,
        `commit ${id} author email`,
        `commit ${id} author private-word`,
        `commit ${id} message:3 private-word`,
      ],
      WORD,
      address,
      'subject',
    );
    repo.ok(['commit', '-q', '--amend', SKIP, '-m', 'subject', '--reset-author']);
    assertPassed(repo.git(['push']));
  });

  test('a branch name', () => {
    const repo = makeRepo();
    repo.ok(['switch', '-q', '-c', `feature/${WORD}-list`]);
    pushBlocked(repo, ['-u', 'origin', 'HEAD'], ['branch name private-word'], WORD);
    repo.ok(['switch', '-q', '-c', 'feature/shopping-list']);
    assertPassed(repo.git(['push', '-u', 'origin', 'HEAD']));
    // The local name is not published; the remote name is.
    pushBlocked(repo, ['origin', `HEAD:refs/heads/${WORD}`], ['branch name private-word'], WORD);
  });

  test('a path, and a pure rename', () => {
    const repo = makeRepo();
    repo.add('list.md', clean);
    repo.ok(['commit', '-q', '-m', 'list']);
    repo.ok(['push', '-q']);
    repo.ok(['mv', 'list.md', `${WORD}.md`]);
    repo.ok(['commit', '-q', SKIP, '-m', 'rename']);
    pushBlocked(repo, [], [`commit ${repo.short()} file name #1 private-word`], WORD);
    repo.ok(['reset', '-q', '--hard', 'HEAD~1']);
    repo.ok(['mv', 'list.md', 'groceries.md']);
    repo.ok(['commit', '-q', '-m', 'rename']);
    assertPassed(repo.git(['push']));
    repo.ok(['mv', 'groceries.md', 'list.md']);
    repo.ok(['commit', '-q', '-m', 'and back']);
    repo.ok(['mv', 'list.md', `${WORD}.md`]);
    repo.ok(['commit', '-q', SKIP, '-m', 'rename']);
    // Without the hooks skipped, the rename is stopped at once.
    repo.ok(['mv', `${WORD}.md`, 'other.md']);
    repo.ok(['commit', '-q', SKIP, '-m', 'back']);
    repo.ok(['mv', 'other.md', `${WORD}.md`]);
    assertBlocked(repo.git(['commit', '-m', 'again']), ['file name #1 private-word'], WORD);
  });

  test('tag names, tag messages and tags that point at a file', () => {
    const repo = makeRepo();
    repo.ok(['tag', `v-${WORD}`]);
    pushBlocked(repo, ['origin', `v-${WORD}`], ['tag name private-word'], WORD);

    repo.ok(['tag', '-a', 'v1', '-m', `for ${WORD}`]);
    pushBlocked(repo, ['origin', 'v1'], [`tag ${repo.short('v1')} message:1 private-word`], WORD);

    const blob = repo.ok(['hash-object', '-w', '--stdin'], { input: planted });
    repo.ok(['tag', 'note', blob]);
    pushBlocked(repo, ['origin', 'note'], [`blob ${blob.slice(0, 7)} tagged-file:1 private-word`], WORD);
    repo.ok(['tag', 'note2', repo.ok(['hash-object', '-w', '--stdin'], { input: clean })]);
    assertPassed(repo.git(['push', 'origin', 'note2']));

    repo.ok(['tag', '-a', 'v2', '-m', 'release two']);
    assertPassed(repo.git(['push', 'origin', 'v2']));
  });

  test('a signature block cannot carry words past the check', () => {
    const repo = makeRepo();
    const armour = (body) => `one\n\n-----BEGIN PGP SIGNATURE-----\n\n${body}\n-----END PGP SIGNATURE-----`;
    repo.ok(['tag', '-a', 'v1', '-m', armour(`met ${WORD} today`)]);
    pushBlocked(repo, ['origin', 'v1'], [`tag ${repo.short('v1')} message:5 private-word`], WORD);
    repo.ok(['tag', '-a', 'v2', '-m', armour(`abc${SHORT}/def+ghi==`)]);
    assertPassed(repo.git(['push', 'origin', 'v2']));
  });

  test('a tag whose tagger is not on the allowlist', () => {
    const repo = makeRepo();
    repo.ok(['tag', '-a', 'v1', '-m', 'one'], { env: { GIT_COMMITTER_NAME: 'Some Body' } });
    pushBlocked(repo, ['origin', 'v1'], [`tag ${repo.short('v1')} tagger identity`], 'Some Body');
    repo.ok(['tag', '-f', '-a', 'v1', '-m', 'one']);
    assertPassed(repo.git(['push', 'origin', 'v1']));
  });

  test('a missing word list', () => {
    const repo = makeRepo();
    sneak(repo, 'a.txt', clean);
    const result = repo.git(['push'], { env: { CAVE_PRIVACY_TERMS_FILE: path.join(repo.base, 'none') } });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /word list is missing/);
    assert.notEqual(run('git', ['rev-parse', 'main'], { cwd: repo.remote, env: repo.env }).stdout.trim(), repo.head());
  });

  test('deleting a remote branch is always allowed', () => {
    const repo = makeRepo();
    repo.ok(['switch', '-q', '-c', `old/${WORD}`]);
    repo.ok(['push', '-q', SKIP, '-u', 'origin', 'HEAD']);
    repo.ok(['switch', '-q', 'main']);
    const env = { CAVE_PRIVACY_TERMS_FILE: path.join(repo.base, 'none') };
    const result = repo.git(['push', 'origin', `:old/${WORD}`], { env });
    assert.equal(result.code, 0, result.stderr);
    assert.equal(remoteHas(repo, `old/${WORD}`), false);
  });

  test('a remote that was recreated gets everything checked again', () => {
    const repo = makeRepo();
    const leaked = sneak(repo, 'a.txt', planted);
    repo.ok(['push', '-q', SKIP]);
    sneak(repo, 'a.txt', clean);
    // Tracking refs still claim the remote has the leak; it has nothing.
    rmSync(repo.remote, { recursive: true });
    run('git', ['init', '--bare', '-q', '-b', 'main', repo.remote], { env: repo.env });
    pushBlocked(repo, ['origin', 'main'], [`commit ${leaked} a.txt:1 private-word`], WORD);
  });

  test('replacement refs do not hide what is pushed', () => {
    const repo = makeRepo();
    const leaked = sneak(repo, 'a.txt', planted);
    const bad = repo.ok(['rev-parse', 'HEAD:a.txt']);
    const harmless = repo.ok(['hash-object', '-w', '--stdin'], { input: clean });
    repo.ok(['replace', bad, harmless]);
    pushBlocked(repo, [], [`commit ${leaked} a.txt:1 private-word`], WORD);
    repo.ok(['replace', '-d', bad]);
    repo.ok(['reset', '-q', '--hard', 'HEAD~1']);
    sneak(repo, 'a.txt', clean);
    assertPassed(repo.git(['push']));
  });

  test('a branch from before the check, without the scanner', () => {
    const repo = makeRepo();
    repo.ok(['switch', '-q', '--orphan', 'before']);
    rmSync(path.join(repo.dir, 'tools'), { recursive: true, force: true });
    repo.add('a.txt', clean);
    const commit = repo.git(['commit', '-m', 'x']);
    assert.notEqual(commit.code, 0);
    assert.match(commit.stderr, /no scanner; blocked/);
    repo.ok(['commit', '-q', SKIP, '-m', 'x']);
    const push = repo.git(['push', '-u', 'origin', 'before']);
    assert.notEqual(push.code, 0);
    assert.match(push.stderr, /no scanner; blocked/);
    assert.equal(remoteHas(repo, 'before'), false);
  });

  test('a second worktree uses the same hooks', () => {
    const repo = makeRepo();
    const other = path.join(repo.base, 'other tree');
    repo.ok(['worktree', 'add', '-q', '-b', 'side', other]);
    write(other, 'a.txt', planted);
    repo.ok(['add', 'a.txt'], { cwd: other });
    assertBlocked(repo.git(['commit', '-m', 'x'], { cwd: other }), ['a.txt:1 private-word'], WORD);
    repo.ok(['commit', '-q', SKIP, '-m', 'x'], { cwd: other });
    const id = repo.ok(['rev-parse', 'HEAD'], { cwd: other }).slice(0, 7);
    assertBlocked(repo.git(['push', '-u', 'origin', 'side'], { cwd: other }), [`commit ${id} a.txt:1 private-word`], WORD);
    write(other, 'a.txt', clean);
    repo.ok(['commit', '-q', '-am', 'y', SKIP], { cwd: other });
    repo.ok(['reset', '-q', '--soft', 'main'], { cwd: other });
    assertPassed(repo.git(['commit', '-q', '-m', 'clean'], { cwd: other }));
    assertPassed(repo.git(['push', '-q', '-u', 'origin', 'side'], { cwd: other }));
  });
});
