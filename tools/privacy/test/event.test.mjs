// The online check: what it says (only "pass" or "fail") and when.
import assert from 'node:assert/strict';
import path from 'node:path';
import { before, describe, test } from 'node:test';
import { TERMS, WORD, mail, makeRepo, write } from './helpers.mjs';

const SKIP = '--no-verify';
let repo;
let base;
let head;
before(() => {
  repo = makeRepo();
  base = repo.head();
  repo.ok(['switch', '-q', '-c', 'topic']);
  repo.add('a.txt', 'harmless\n');
  repo.ok(['commit', '-q', '-m', 'harmless']);
  head = repo.head();
});

function pull({ title = 'A change', body = 'Harmless.', branch = 'topic', fork = false, association = 'OWNER', sha = head } = {}) {
  return {
    repository: { full_name: 'o/r', fork: false },
    pull_request: {
      title,
      body,
      author_association: association,
      head: { sha, ref: branch, repo: { full_name: fork ? 'x/r' : 'o/r' } },
      base: { sha: base },
    },
  };
}

const push = ({ ref = 'refs/heads/topic', after = head, fork = false, deleted = false } = {}) => ({
  ref,
  after,
  deleted,
  repository: { full_name: 'o/r', fork },
});

function check(name, payload, { terms = TERMS, actor = 'someone', cwd, env = {} } = {}) {
  const file = write(repo.base, 'event.json', JSON.stringify(payload));
  const result = repo.scan(['event'], {
    cwd,
    env: {
      GITHUB_EVENT_NAME: name,
      GITHUB_EVENT_PATH: file,
      GITHUB_SHA: head,
      GITHUB_ACTOR: actor,
      PRIVACY_TERMS: terms,
      // The online check has no word list file.
      CAVE_PRIVACY_TERMS_FILE: path.join(repo.base, 'none'),
      ...env,
    },
  });
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /^(pass|fail)\n$/);
  assert.equal(result.code, result.stdout === 'pass\n' ? 0 : 1);
  return result.stdout.trim();
}

describe('pull requests', () => {
  test('title, body and branch name', () => {
    assert.equal(check('pull_request', pull()), 'pass');
    assert.equal(check('pull_request', pull({ body: null })), 'pass');
    assert.equal(check('pull_request', pull({ title: `for ${WORD}` })), 'fail');
    assert.equal(check('pull_request', pull({ body: `for ${WORD}` })), 'fail');
    assert.equal(check('pull_request', pull({ branch: `${WORD}-plan` })), 'fail');
    assert.equal(check('pull_request', pull({ body: mail() })), 'fail');
  });

  test('a fork runs the general rules only, even if a secret were there', () => {
    for (const terms of ['', TERMS]) {
      const options = { terms };
      assert.equal(check('pull_request', pull({ fork: true, title: WORD }), options), 'pass');
      assert.equal(check('pull_request', pull({ fork: true, title: mail() }), options), 'fail');
    }
  });

  test('a stranger cannot test words against the list from a branch that is here', () => {
    assert.equal(check('pull_request', pull({ association: 'NONE', title: WORD })), 'pass');
    assert.equal(check('pull_request', pull({ association: 'CONTRIBUTOR', title: WORD })), 'pass');
    assert.equal(check('pull_request', pull({ association: 'COLLABORATOR', title: WORD })), 'fail');
    assert.equal(check('pull_request', pull({ association: 'NONE' }), { terms: '' }), 'fail');
  });

  test('a missing or broken secret fails, except for Dependabot', () => {
    assert.equal(check('pull_request', pull(), { terms: '' }), 'fail');
    assert.equal(check('pull_request', pull(), { terms: '# empty\n' }), 'fail');
    assert.equal(check('pull_request', pull(), { terms: 'nonsense' }), 'fail');
    const bot = { terms: '', actor: 'dependabot[bot]' };
    assert.equal(check('pull_request', pull({ association: 'NONE' }), bot), 'pass');
    assert.equal(check('pull_request', pull({ association: 'NONE', title: mail() }), bot), 'fail');
  });

  test('a fork may bring its own name, but not rewrite what is already here', () => {
    repo.ok(['switch', '-q', '-c', 'theirs', base]);
    repo.add('b.txt', 'harmless\n');
    repo.ok(['commit', '-q', SKIP, '-m', 'b', '--author=Some Body <body@example.com>']);
    const theirs = repo.head();
    assert.equal(check('pull_request', pull({ sha: theirs, fork: true })), 'pass');
    assert.equal(check('pull_request', pull({ sha: theirs })), 'fail');
    repo.ok(['switch', '-q', 'topic']);
  });
});

describe('pushes', () => {
  test('history and branch name', () => {
    assert.equal(check('push', push()), 'pass');
    assert.equal(check('push', push({ ref: `refs/heads/${WORD}` })), 'fail');
    assert.equal(check('push', push(), { terms: '' }), 'fail');
    assert.equal(check('push', push({ fork: true }), { terms: '' }), 'pass');
    assert.equal(check('push', push(), { terms: '', actor: 'dependabot[bot]' }), 'pass');
    assert.equal(check('push', push({ deleted: true })), 'pass');
  });

  test('a leak anywhere in the history', () => {
    repo.ok(['switch', '-q', '-c', 'leaky', base]);
    repo.add('c.txt', `${WORD}\n`);
    repo.ok(['commit', '-q', SKIP, '-m', 'c']);
    repo.add('c.txt', 'removed\n');
    repo.ok(['commit', '-q', SKIP, '-m', 'removed']);
    const leaky = repo.head();
    assert.equal(check('push', push({ after: leaky })), 'fail');
    repo.ok(['switch', '-q', 'topic']);
  });

  test('a tag and its message', () => {
    repo.ok(['tag', '-a', 'v1', '-m', 'one']);
    repo.ok(['tag', '-a', 'v2', '-m', WORD]);
    const tag = (name) => push({ ref: `refs/tags/${name}`, after: repo.ok(['rev-parse', name]) });
    assert.equal(check('push', tag('v1')), 'pass');
    assert.equal(check('push', tag('v2')), 'fail');
  });

  test('a commit that is not there fails', () => {
    assert.equal(check('push', push({ after: '1'.repeat(40) })), 'fail');
  });
});

describe('other events', () => {
  test('a release run checks the history', () => {
    assert.equal(check('workflow_dispatch', {}), 'pass');
    assert.equal(check('workflow_dispatch', {}, { terms: '' }), 'fail');
  });

  test('events a stranger can trigger fail without a look', () => {
    for (const name of ['issue_comment', 'issues', 'pull_request_target', 'pull_request_review', 'discussion', 'fork', '']) {
      assert.equal(check(name, pull()), 'fail', name);
    }
  });

  test('a shallow clone fails', () => {
    repo.ok(['push', '-q', SKIP, 'origin', 'topic']);
    const shallow = path.join(repo.base, 'shallow');
    repo.ok(['clone', '-q', '--depth', '1', '-b', 'topic', `file://${repo.remote}`, shallow], { cwd: repo.base });
    assert.equal(check('push', push(), { cwd: shallow }), 'fail');
    assert.equal(check('push', push()), 'pass');
  });

  test('a broken event file fails', () => {
    assert.equal(check('push', null), 'fail');
    assert.equal(check('push', push(), { env: { GITHUB_EVENT_PATH: '/nonexistent' } }), 'fail');
  });
});
