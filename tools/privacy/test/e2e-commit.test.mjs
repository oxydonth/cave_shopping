// End to end, committing: temporary repositories with the real hooks.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  AUTHOR, CO_AUTHOR, SKIP, WORD, assertBlocked, assertPassed, assertSilentAbout, clean, jpeg, mail, makeRepo, planted, reported, run, segment, sneak, tempDir, write,
} from './helpers.mjs';

describe('ordinary work passes', () => {
  test('a commit with the Claude co-author line', () => {
    const repo = makeRepo();
    repo.add('notes.md', clean);
    assertPassed(repo.git(['commit', '-m', `add notes\n\n${CO_AUTHOR}`]));
    assertPassed(repo.git(['push']));
    assert.equal(run('git', ['rev-parse', 'main'], { cwd: repo.remote, env: repo.env }).stdout.trim(), repo.head());
    // Nothing to push is fine too.
    assertPassed(repo.git(['push']));
  });

  test('a package-lock.json with 500 packages', () => {
    const repo = makeRepo();
    const packages = { '': { name: 'app', version: '1.0.0', license: 'MIT' } };
    for (let i = 0; i < 500; i += 1) {
      const name = i % 3 ? `dep-${i}` : `@scope${i}/dep-${i}`;
      packages[`node_modules/${name}`] = {
        version: `${i % 20}.${i % 7}.${i}`,
        resolved: `https://registry.npmjs.org/${name}/-/dep-${i}-${i % 20}.${i % 7}.${i}.tgz`,
        integrity: `sha512-${randomBytes(64).toString('base64')}`,
        dev: i % 2 === 0,
        license: 'MIT',
        engines: { node: '>=18.12.0 || >=20.0.0' },
        funding: { url: 'https://github.com/sponsors/someone' },
        peerDependencies: { [`peer-${i}`]: '^7.0.0 || ^8.0.0-beta.1' },
      };
    }
    repo.add('package-lock.json', JSON.stringify({ name: 'app', lockfileVersion: 3, requires: true, packages }, null, 2));
    assertPassed(repo.git(['commit', '-q', '-m', 'lock']));
    assertPassed(repo.git(['push']));
  });
});

describe('before the commit', () => {
  test('the staged version counts, not the working copy', () => {
    const repo = makeRepo();
    repo.add('a.txt', planted);
    repo.write('a.txt', clean);
    assertBlocked(repo.git(['commit', '-m', 'x']), ['a.txt:1 private-word'], WORD);

    repo.add('a.txt', clean);
    repo.write('a.txt', planted);
    assertPassed(repo.git(['commit', '-m', 'x']));
    // "commit -a" takes the working copy, through a temporary index.
    assertBlocked(repo.git(['commit', '-am', 'y']), ['a.txt:1 private-word'], WORD);
  });

  test('a file only announced with "add -N" is not part of the commit', () => {
    const repo = makeRepo();
    repo.write(`${WORD}.md`, planted);
    repo.ok(['add', '-N', '.']);
    repo.add('a.txt', clean);
    assertPassed(repo.git(['commit', '-m', 'x']));
    assertBlocked(repo.git(['commit', '-am', 'y']), ['file name #1 private-word', 'file name #1:1 private-word'], WORD);
  });

  test('the first commit of a repository', () => {
    const repo = makeRepo({ commit: false });
    repo.add('a.txt', planted);
    assertBlocked(repo.git(['commit', '-m', 'first']), ['a.txt:1 private-word'], WORD);
    repo.add('a.txt', clean);
    assertPassed(repo.git(['commit', '-m', 'first']));
  });

  test('a path, without showing it', () => {
    const repo = makeRepo();
    repo.add(`notes/${WORD}.md`, `line\n${mail()}\n`);
    assertBlocked(
      repo.git(['commit', '-m', 'x']),
      ['file name #1 private-word', 'file name #1:2 email'],
      WORD,
      mail(),
    );
    repo.ok(['rm', '-q', '--cached', `notes/${WORD}.md`]);
    repo.add('notes/list.md', 'line\nperson@example.com\n');
    assertPassed(repo.git(['commit', '-m', 'x']));
  });

  test('a symlink target', () => {
    const repo = makeRepo();
    symlinkSync(`../${WORD}/file`, path.join(repo.dir, 'link'));
    repo.ok(['add', 'link']);
    assertBlocked(repo.git(['commit', '-m', 'x']), ['link:1 private-word'], WORD);
    rmSync(path.join(repo.dir, 'link'));
    symlinkSync('../other/file', path.join(repo.dir, 'link'));
    repo.ok(['add', 'link']);
    assertPassed(repo.git(['commit', '-m', 'x']));
  });

  test('a path whose bytes are not UTF-8', () => {
    const repo = makeRepo();
    writeFileSync(Buffer.concat([Buffer.from(`${repo.dir}/M`), Buffer.from([0xfc]), Buffer.from('x.txt')]), clean);
    repo.ok(['add', '-A']);
    assertBlocked(repo.git(['commit', '-m', 'x']), ['file name #1 unreadable']);
    repo.ok(['rm', '-q', '-r', '--cached', '.']);
    repo.ok(['reset', '-q']);
    repo.add('Müx.txt', clean);
    assertPassed(repo.git(['commit', '-m', 'x']));
  });

  test('files that do not belong here, and pictures with data', () => {
    const repo = makeRepo();
    repo.add('photo.jpg', jpeg(segment(0xe1, `Exif\x00\x00${WORD}`)));
    repo.add('scan.pdf', `%PDF-1.7 ${WORD}`);
    assertBlocked(
      repo.git(['commit', '-m', 'x']),
      ['photo.jpg image-metadata', 'scan.pdf file-type', 'scan.pdf:1 private-word'],
      WORD,
    );
    repo.ok(['rm', '-q', '--cached', 'scan.pdf']);
    repo.add('photo.jpg', jpeg());
    assertPassed(repo.git(['commit', '-m', 'x']));
  });

  test('the author and committer Git is about to use', () => {
    const repo = makeRepo();
    repo.add('a.txt', clean);
    const other = mail('owner');
    const author = `--author=Some Body <${other}>`;
    assertBlocked(
      repo.git(['commit', '-m', 'x', author]),
      ['author identity identity', 'author identity email'],
      other,
      'Some Body',
    );
    assertBlocked(
      repo.git(['commit', '-m', 'x'], { env: { GIT_COMMITTER_NAME: `${AUTHOR.name} ${WORD}` } }),
      ['committer identity identity', 'committer identity private-word'],
      WORD,
    );
    assertPassed(repo.git(['commit', '-m', 'x']));
  });

  test('file names with spaces and line breaks', () => {
    const repo = makeRepo();
    repo.add('a b.txt', planted);
    repo.add('c\nd.txt', planted);
    assertBlocked(
      repo.git(['commit', '-m', 'x']),
      ['a b.txt:1 private-word', '"c\\nd.txt":1 private-word'],
      WORD,
    );
    repo.add('a b.txt', clean);
    repo.add('c\nd.txt', clean);
    assertPassed(repo.git(['commit', '-m', 'x']));
    assertPassed(repo.git(['push']));
  });

  test('a missing word list, an empty one, a missing scanner and a missing Node', () => {
    const repo = makeRepo();
    repo.add('a.txt', clean);
    const blocked = (options, pattern) => {
      const result = repo.git(['commit', '-m', 'x'], options);
      assert.notEqual(result.code, 0);
      assert.match(result.stderr, pattern);
    };
    blocked({ env: { CAVE_PRIVACY_TERMS_FILE: path.join(repo.base, 'none.txt') } }, /word list is missing/);
    blocked({ env: { CAVE_PRIVACY_TERMS_FILE: write(repo.base, 'empty.txt', '# only\n') } }, /no entries/);
    blocked({ env: { CAVE_PRIVACY_TERMS_FILE: write(repo.dir, 'terms-copy.txt', 'word: x\n') } }, /inside the repository/);
    rmSync(path.join(repo.dir, 'terms-copy.txt'));

    const scanner = path.join(repo.dir, 'tools/privacy/scan.mjs');
    renameSync(scanner, `${scanner}.away`);
    blocked({}, /no scanner; blocked/);
    writeFileSync(scanner, '');
    blocked({}, /no scanner; blocked/);
    writeFileSync(scanner, 'this is not JavaScript {{{');
    blocked({}, /SyntaxError/);
    renameSync(`${scanner}.away`, scanner);

    const config = path.join(repo.dir, 'tools/privacy/config.json');
    renameSync(config, `${config}.away`);
    blocked({}, /config\.json cannot be read/);
    renameSync(`${config}.away`, config);

    // A PATH with Git and a shell, but no Node.
    const bin = tempDir('bin');
    for (const tool of ['git', 'sh']) symlinkSync(run('which', [tool]).stdout.trim(), path.join(bin, tool));
    blocked({ env: { PATH: bin } }, /Node is not on the PATH; blocked/);

    assertPassed(repo.git(['commit', '-q', '-m', 'x']));
  });
});

describe('the commit message', () => {
  test('message and trailers', () => {
    const repo = makeRepo();
    repo.add('a.txt', clean);
    assertBlocked(repo.git(['commit', '-m', `subject ${WORD}`]), ['message:1 private-word'], WORD);
    assertBlocked(
      repo.git(['commit', '-m', `subject\n\nReviewed-by: x <${mail()}>`]),
      ['message:3 email'],
      mail(),
    );
    assertPassed(repo.git(['commit', '-m', `subject\n\n${CO_AUTHOR}`]));
  });

  test('a "#" line given with -m stays in the message, so it is checked', () => {
    const repo = makeRepo();
    repo.add('a.txt', clean);
    assertBlocked(repo.git(['commit', '-m', `subject\n\n# ${WORD}`]), ['message:3 private-word'], WORD);
    assertPassed(repo.git(['commit', '-m', 'subject\n\n# a heading']));
  });

  test('template comments and the diff of "commit -v" are not part of the message', () => {
    const repo = makeRepo();
    // Put a listed word on the remote, then remove it: the diff shows it.
    sneak(repo, 'a.txt', planted);
    repo.ok(['push', '-q', SKIP]);
    repo.add('a.txt', clean);
    const editor = write(repo.base, 'editor.sh', '#!/bin/sh\nsed -i "1s/^/remove a name/" "$1"\ncp "$1" "$1.seen"\n');
    const env = { GIT_EDITOR: `sh ${editor}` };
    assertPassed(repo.git(['commit', '-v'], { env }));
    assert.equal(repo.ok(['log', '-1', '--format=%B']), 'remove a name');
    assertPassed(repo.git(['push']));
  });

  test('text below a scissors line that Git would keep is checked', () => {
    const repo = makeRepo();
    repo.add('a.txt', clean);
    const scissors = '# ------------------------ >8 ------------------------';
    const editor = write(repo.base, 'editor.sh', `#!/bin/sh\nprintf 'subject\\n\\n%s\\n${WORD}\\n' '${scissors}' > "$1"\n`);
    assertBlocked(repo.git(['commit'], { env: { GIT_EDITOR: `sh ${editor}` } }), ['message:4 private-word'], WORD);
    writeFileSync(editor, `#!/bin/sh\nprintf 'subject\\n\\n%s\\nfine\\n' '${scissors}' > "$1"\n`);
    assertPassed(repo.git(['commit'], { env: { GIT_EDITOR: `sh ${editor}` } }));
  });

  test('the message of a merge', () => {
    const repo = makeRepo();
    repo.ok(['switch', '-q', '-c', 'side']);
    repo.add('b.txt', clean);
    repo.ok(['commit', '-q', '-m', 'b']);
    repo.ok(['switch', '-q', 'main']);
    const result = repo.git(['merge', '--no-ff', '-m', `merge for ${WORD}`, 'side']);
    assert.notEqual(result.code, 0);
    assert.deepEqual(reported(result), ['message:1 private-word']);
    assertSilentAbout(result, WORD);
    repo.ok(['merge', '--abort']);
    assertPassed(repo.git(['merge', '--no-ff', '-m', 'merge for the list', 'side']));
  });
});
