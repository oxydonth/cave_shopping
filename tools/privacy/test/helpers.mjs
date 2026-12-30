// Shared by the tests. Every word, person and address here is invented, and
// anything a rule would match is put together at run time.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const SCAN = path.join(ROOT, 'tools/privacy/scan.mjs');
export const AUTHOR = { name: 'oxydonth', email: '3259628+oxydonth@users.noreply.github.com' };
export const CO_AUTHOR = 'Co-Authored-By: Claude <noreply@anthropic.com>';

export const WORD = 'Quorvax';
export const SHORT = 'Vex';
export const PLACE = 'Zellmoor';
export const TARGET = 1000 + 234;
export const TERMS = [
  '# invented',
  `word: ${WORD}`,
  `word: ${SHORT}`,
  'word: Möhrquist',
  'word: Straßfeldt',
  'word: Tamsin Orrel',
  'word: کیاریس',
  `place: ${PLACE}`,
  `target: ${TARGET}`,
  `except: ${WORD} Institute`,
  '',
].join('\n');

/** An email address that the rules must block. */
export const mail = (who = 'person') => [who, 'post.firma-zz.de'].join('@');

const made = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

export function tempDir(label = 'privacy') {
  const dir = mkdtempSync(path.join(tmpdir(), `${label}-`));
  made.push(dir);
  return dir;
}

export function write(dir, name, content) {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

/** An environment that reaches neither the owner's settings nor the word list. */
export function cleanEnv(home, extra = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(?:GIT_|GITHUB_|CAVE_|PRIVACY_|NODE_TEST)/.test(key)) env[key] = value;
  }
  return {
    ...env,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, '.config'),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    LC_ALL: 'C.UTF-8',
    ...extra,
  };
}

export function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  return { code: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

let textSandbox;
/** A folder, list and environment for runs of the command line without a repository of their own. */
export function sandbox() {
  if (textSandbox) return textSandbox;
  const dir = tempDir('sandbox');
  const list = write(dir, 'terms.txt', TERMS);
  textSandbox = { dir, list, env: cleanEnv(dir, { CAVE_PRIVACY_TERMS_FILE: list }) };
  return textSandbox;
}

export const scanCli = (args, { input, env = {}, cwd } = {}) => {
  const box = sandbox();
  return run(process.execPath, [SCAN, ...args], { input, cwd: cwd ?? box.dir, env: { ...box.env, ...env } });
};

/** The same without waiting, for tests that run side by side. */
export async function scanCliAsync(args, { input }) {
  const box = sandbox();
  const child = spawn(process.execPath, [SCAN, ...args], { cwd: box.dir, env: box.env });
  const result = { code: null, stdout: '', stderr: '' };
  child.stdout.on('data', (chunk) => (result.stdout += chunk));
  child.stderr.on('data', (chunk) => (result.stderr += chunk));
  child.stdin.end(input);
  [result.code] = await once(child, 'close');
  return result;
}

/** Neither stream may repeat what was planted. */
export function assertSilentAbout(result, ...planted) {
  const both = `${result.stdout}\n${result.stderr}`.toLowerCase();
  for (const value of planted) {
    assert.ok(!both.includes(String(value).toLowerCase()), 'output repeats a planted value');
  }
}

/** The findings of a report, as the lines "where rule" under its heading. */
export function reported(result) {
  const found = [];
  let inside = false;
  for (const line of result.stderr.split('\n')) {
    if (line.startsWith('privacy: blocked')) inside = true;
    else if (inside && line.startsWith('  ')) found.push(line.trim());
    else inside = false;
  }
  return found;
}

export function assertBlocked(result, expected, ...planted) {
  assert.equal(result.code, 1, `expected a block, got ${result.code}: ${result.stderr}`);
  assert.deepEqual(reported(result).sort(), [...expected].sort());
  assertSilentAbout(result, ...planted);
}

export function assertPassed(result) {
  assert.equal(result.code, 0, `expected a pass, got ${result.code}: ${result.stderr}${result.stdout}`);
  assert.deepEqual(reported(result), []);
}

// ---------------------------------------------------------------- repositories

const SCANNER_FILES = ['scan.mjs', 'rules.mjs', 'terms.mjs', 'hooks.mjs', 'setup.mjs', 'claude-guard.mjs', 'config.json'];

/** A repository with the real scanner, real hooks installed by setup, and a bare remote. */
export function makeRepo({ setup = true, commit = true } = {}) {
  const base = tempDir('repo');
  const dir = path.join(base, 'work');
  const remote = path.join(base, 'remote.git');
  const list = write(base, 'private-terms.txt', TERMS);
  const env = cleanEnv(base, { CAVE_PRIVACY_TERMS_FILE: list });
  const repo = { base, dir, remote, list, env };

  repo.git = (args, options = {}) =>
    run('git', args, { cwd: options.cwd ?? dir, env: { ...env, ...options.env }, input: options.input });
  repo.ok = (args, options) => {
    const result = repo.git(args, options);
    assert.equal(result.code, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
    return result.stdout.trim();
  };
  repo.write = (name, content) => write(dir, name, content);
  repo.add = (name, content) => {
    repo.write(name, content);
    repo.ok(['add', '--', name]);
  };
  repo.head = () => repo.ok(['rev-parse', 'HEAD']);
  repo.short = (revision = 'HEAD') => repo.ok(['rev-parse', revision]).slice(0, 7);
  repo.scan = (args, options = {}) =>
    run(process.execPath, [path.join(dir, 'tools/privacy/scan.mjs'), ...args], {
      cwd: options.cwd ?? dir,
      env: { ...env, ...options.env },
      input: options.input,
    });

  run('git', ['init', '--bare', '-q', '-b', 'main', remote], { env });
  run('git', ['init', '-q', '-b', 'main', dir], { env });
  repo.ok(['config', 'user.name', AUTHOR.name]);
  repo.ok(['config', 'user.email', AUTHOR.email]);
  repo.ok(['remote', 'add', 'origin', remote]);
  mkdirSync(path.join(dir, 'tools/privacy'), { recursive: true });
  for (const file of SCANNER_FILES) cpSync(path.join(ROOT, 'tools/privacy', file), path.join(dir, 'tools/privacy', file));
  cpSync(path.join(ROOT, 'package.json'), path.join(dir, 'package.json'));
  if (setup) {
    const result = run(process.execPath, [path.join(dir, 'tools/privacy/setup.mjs')], { cwd: dir, env });
    assert.equal(result.code, 0, result.stderr);
  }
  if (commit) {
    repo.ok(['add', '-A']);
    repo.ok(['commit', '-q', '-m', `start\n\n${CO_AUTHOR}`]);
    repo.ok(['push', '-q', '-u', 'origin', 'main']);
  }
  return repo;
}

export const readConfig = () => JSON.parse(readFileSync(path.join(ROOT, 'tools/privacy/config.json'), 'utf8'));

// ---------------------------------------------------------------- end to end

export const SKIP = '--no-verify';
export const clean = 'nothing personal\n';
export const planted = `about ${WORD}\n`;

/** The remote must not have received the branch. */
export const remoteHas = (repo, ref) => run('git', ['rev-parse', '-q', '--verify', ref], { cwd: repo.remote, env: repo.env }).code === 0;

/** A commit made without the hooks, as a person could in their own terminal. */
export function sneak(repo, name, content, message = 'add a file') {
  repo.add(name, content);
  repo.ok(['commit', '-q', SKIP, '-m', message]);
  return repo.short();
}

/** A push that the hook must stop, leaving the remote as it was. */
export function pushBlocked(repo, args, expected, ...values) {
  const before = run('git', ['show-ref'], { cwd: repo.remote, env: repo.env }).stdout;
  assertBlocked(repo.git(['push', ...args]), expected, ...values);
  assert.equal(run('git', ['show-ref'], { cwd: repo.remote, env: repo.env }).stdout, before);
}

// ---------------------------------------------------------------- images

function chunk(type, data = Buffer.alloc(0)) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}

export function png(...extra) {
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    ...extra.map(([type, data]) => chunk(type, Buffer.from(data, 'latin1'))),
    chunk('IDAT', Buffer.from([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01])),
    chunk('IEND'),
  ]);
}

export function segment(marker, data) {
  const body = Buffer.from(data, 'latin1');
  const length = Buffer.alloc(2);
  length.writeUInt16BE(body.length + 2);
  return Buffer.concat([Buffer.from([0xff, marker]), length, body]);
}

export function jpeg(...extra) {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, 'JFIF\x00\x01\x02\x00\x00\x01\x00\x01\x00\x00'),
    ...extra,
    segment(0xda, '\x01\x01\x00\x00\x3f\x00'),
    Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]),
    Buffer.from([0xff, 0xd9]),
  ]);
}
