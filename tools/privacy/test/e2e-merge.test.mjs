// End to end: merges, other authors, main, history and exceptions.
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  SHORT, SKIP, WORD, assertBlocked, assertPassed, assertSilentAbout, clean, mail, makeRepo, planted, pushBlocked, reported, run, sneak,
} from './helpers.mjs';

describe('merging a branch on the command line', () => {
  /** A pushed side branch, with main checked out again. */
  const branch = (content = clean) => {
    const repo = makeRepo();
    repo.ok(['switch', '-q', '-c', 'side']);
    sneak(repo, 'b.txt', content);
    repo.ok(['switch', '-q', 'main']);
    return repo;
  };
  const MERGE = ['merge', '--no-ff', '--no-edit', 'side'];
  const parents = (repo) => repo.ok(['rev-list', '--parents', '-n', '1', 'HEAD']).split(' ').length - 1;

  test('a merge commit by the alias passes, and so does the push of main', () => {
    const repo = branch();
    repo.ok(['push', '-q', 'origin', 'side']);
    assertPassed(repo.git(MERGE));
    assert.equal(parents(repo), 2);
    assertPassed(repo.git(['push', 'origin', 'main']));
    assert.equal(run('git', ['rev-parse', 'main'], { cwd: repo.remote, env: repo.env }).stdout.trim(), repo.head());
    assertPassed(repo.scan(['history', 'HEAD']));
  });

  test('a merge commit by a committer who is not on the allowlist', () => {
    const repo = branch();
    const env = { GIT_COMMITTER_NAME: 'Some Body' };
    const stopped = repo.git(MERGE, { env });
    assert.notEqual(stopped.code, 0);
    assert.deepEqual(reported(stopped), ['committer identity identity']);
    assertSilentAbout(stopped, 'Some Body');
    repo.ok(['merge', '--abort']);
    // Made past the hook, it is still stopped at the push and by the history scan.
    repo.ok([...MERGE, SKIP], { env });
    assert.equal(parents(repo), 2);
    const expected = [`commit ${repo.short()} committer identity`];
    pushBlocked(repo, ['origin', 'main'], expected, 'Some Body');
    assertBlocked(repo.scan(['history', 'HEAD']), expected, 'Some Body');
  });

  test('a merge that would bring in a listed word', () => {
    const repo = branch(planted);
    const stopped = repo.git(MERGE);
    assert.notEqual(stopped.code, 0);
    assert.deepEqual(reported(stopped), ['b.txt:1 private-word']);
    assertSilentAbout(stopped, WORD);
    assert.equal(repo.ok(['log', '-1', '--format=%s']), `start`);
  });
});

describe('another author, accepted by an exception', () => {
  const stranger = () => ['contributor', 'mail-zz.org'].join('@');

  test('the identity exception also covers the address beside the name', () => {
    const repo = makeRepo();
    repo.add('a.txt', clean);
    repo.ok(['commit', '-q', SKIP, '-m', 'x', `--author=Some Body <${stranger()}>`]);
    const id = repo.short();
    pushBlocked(repo, [], [`commit ${id} author identity`, `commit ${id} author email`], 'Some Body', stranger());

    const file = path.join(repo.dir, 'tools/privacy/config.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    const accept = (rule) => {
      config.exceptions = [{ object: repo.head(), rule, reason: 'reviewed contribution' }];
      writeFileSync(file, JSON.stringify(config));
    };
    // An exception for the address alone does not accept the author.
    accept('email');
    pushBlocked(repo, [], [`commit ${id} author identity`], 'Some Body', stranger());
    accept('identity');
    const pushed = repo.git(['push']);
    assertPassed(pushed);
    assert.match(pushed.stderr, /exception\(s\) used/);
    assertPassed(repo.scan(['history', 'HEAD']));
  });
});

describe('a branch goes into main without being checked out', () => {
  const LATE = 'Nimblix';
  const onBranch = () => {
    const repo = makeRepo();
    repo.ok(['switch', '-q', '-c', 'side']);
    repo.add('b.txt', `about ${LATE}\n`);
    repo.ok(['commit', '-q', '-m', 'b']);
    repo.ok(['push', '-q', '-u', 'origin', 'side']);
    return repo;
  };

  test('the fast-forward passes', () => {
    const repo = onBranch();
    assertPassed(repo.git(['push', 'origin', 'side:main']));
    assert.equal(run('git', ['rev-parse', 'main'], { cwd: repo.remote, env: repo.env }).stdout.trim(), repo.head());
  });

  test('everything new to main is checked again, with the list as it is now', () => {
    const repo = onBranch();
    const id = repo.short();
    appendFileSync(repo.list, `word: ${LATE}\n`);
    // Another branch gets only what the remote lacks; main gets all of it.
    assertPassed(repo.git(['push', 'origin', 'side:second']));
    pushBlocked(repo, ['origin', 'side:main'], [`commit ${id} b.txt:1 private-word`], LATE);
  });
});

describe('history and exceptions', () => {
  test('history checks everything reachable from a commit', () => {
    const repo = makeRepo();
    const added = sneak(repo, 'a.txt', planted);
    assertPassed(repo.scan(['history', 'HEAD~1']));
    sneak(repo, 'a.txt', clean);
    assertBlocked(repo.scan(['history', 'HEAD']), [`commit ${added} a.txt:1 private-word`], WORD);
  });

  test('only what the remote lacks is checked', () => {
    const repo = makeRepo();
    sneak(repo, 'a.txt', planted);
    repo.ok(['push', '-q', SKIP]);
    sneak(repo, 'a.txt', clean);
    // The leak is on the remote already, so this push is not held back by it.
    assertPassed(repo.git(['push']));
    // Also when the local tracking refs are gone: the remote itself is asked.
    repo.ok(['update-ref', '-d', 'refs/remotes/origin/main']);
    repo.ok(['switch', '-q', '-c', 'next']);
    sneak(repo, 'b.txt', clean);
    assertPassed(repo.git(['push', 'origin', 'next']));
  });

  test('history refuses a shallow clone', () => {
    const repo = makeRepo();
    sneak(repo, 'a.txt', clean);
    repo.ok(['push', '-q']);
    const shallow = path.join(repo.base, 'shallow');
    repo.ok(['clone', '-q', '--depth', '1', `file://${repo.remote}`, shallow], { cwd: repo.base });
    const result = repo.scan(['history', 'HEAD'], { cwd: shallow });
    assert.equal(result.code, 2);
    assert.match(result.stderr, /shallow/);
  });

  test('an exception in config.json names an object and a rule, and is counted', () => {
    const repo = makeRepo();
    const address = mail();
    const config = path.join(repo.dir, 'tools/privacy/config.json');
    repo.add('a.txt', `${address}\n${WORD}\n`);
    const blob = repo.ok(['rev-parse', ':a.txt']);
    const except = (...list) => {
      const value = JSON.parse(run('cat', [config]).stdout);
      value.exceptions = list.map((rule) => ({ object: blob, rule, reason: 'test' }));
      writeFileSync(config, JSON.stringify(value));
    };
    except('email', 'private-word', 'secret');
    const result = repo.git(['commit', '-m', 'x']);
    assertBlocked(result, ['a.txt:2 private-word'], address, WORD);
    assert.match(result.stderr, /1 exception\(s\) used/);

    except('phone');
    assertBlocked(repo.git(['commit', '-m', 'x']), ['a.txt:1 email', 'a.txt:2 private-word'], address, WORD);

    writeFileSync(config, '{"authors": []}');
    const broken = repo.git(['commit', '-m', 'x']);
    assert.notEqual(broken.code, 0);
    assert.match(broken.stderr, /config\.json is not valid/);
  });

  test('a short name in a path blocks, inside another word it does not', () => {
    const repo = makeRepo();
    repo.add('convex.md', clean);
    assertPassed(repo.git(['commit', '-m', 'x']));
    repo.add(`${SHORT}.md`, clean);
    assertBlocked(repo.git(['commit', '-m', 'x']), ['file name #1 private-word']);
  });
});
