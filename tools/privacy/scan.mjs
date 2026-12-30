// The privacy scanner of the hooks and of the online check.
//   staged | message <file> | push <remote> <url> | history <commit> | text <file or -> | event
// Exit code: 0 passed, 1 findings, 2 the check itself could not run.
// Nothing printed here may hold matched content, a commit subject or an error text.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_SCAN_BYTES, NEVER_ALLOWED, scanFile, scanName, scanText } from './rules.mjs';
import { PrivacyError, loadTerms, parseTerms, splitLines } from './terms.mjs';

// Anything that ends the process early counts as a block.
process.exitCode = 2;

const here = path.dirname(fileURLToPath(import.meta.url));
const ZERO = /^0+$/;

// ---------------------------------------------------------------- git

function git(args, { input, timeout, env } = {}) {
  const result = spawnSync('git', args, {
    input,
    timeout,
    maxBuffer: 1024 * 1024 * 1024,
    // Replacement refs would show other content than the one that is pushed.
    env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  if (result.status !== 0 || result.error) throw new PrivacyError(`git ${args[0]} failed`);
  return result.stdout;
}

const gitText = (args, options) => git(args, options).toString('utf8').replace(/\n$/, '');

function gitMaybe(args) {
  try {
    return gitText(args);
  } catch {
    return null;
  }
}

/** Bytes as text. `valid` is false when they are not UTF-8, which blocks. */
function decode(buf) {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), valid: true };
  } catch {
    return { text: buf.toString('latin1'), valid: false };
  }
}

function zeroTerminated(buf) {
  const parts = [];
  let from = 0;
  for (let at = buf.indexOf(0); at >= 0; at = buf.indexOf(0, from)) {
    parts.push(buf.subarray(from, at));
    from = at + 1;
  }
  return parts;
}

/** Type, size and, unless too large, content of each object. */
function readObjects(oids) {
  const objects = new Map();
  if (!oids.length) return objects;
  const wanted = [];
  const checked = gitText(['cat-file', '--batch-check'], { input: `${oids.join('\n')}\n` }).split('\n');
  oids.forEach((oid, i) => {
    const [, type, size] = checked[i].split(' ');
    if (!size) throw new PrivacyError('an object is missing from the repository');
    const object = { type, size: Number(size), content: null };
    objects.set(oid, object);
    if (type !== 'blob' || object.size <= MAX_SCAN_BYTES) wanted.push(oid);
  });
  for (let from = 0; from < wanted.length; ) {
    let to = from;
    let total = 0;
    while (to < wanted.length && to - from < 1024 && total < 64e6) total += objects.get(wanted[to++]).size;
    const out = git(['cat-file', '--batch'], { input: `${wanted.slice(from, to).join('\n')}\n` });
    let at = 0;
    for (const oid of wanted.slice(from, to)) {
      const end = out.indexOf(10, at);
      const size = Number(out.toString('latin1', at, end).split(' ')[2]);
      if (end < 0 || !Number.isInteger(size)) throw new PrivacyError('an object could not be read');
      objects.get(oid).content = out.subarray(end + 1, end + 1 + size);
      at = end + size + 2;
    }
    from = to;
  }
  return objects;
}

/** Entries of `diff-index` or `diff-tree` with --raw -z and without renames. */
function rawEntries(out, onCommit) {
  const parts = zeroTerminated(out);
  const entries = [];
  let commit = null;
  for (let i = 0; i < parts.length; i += 1) {
    const head = parts[i].toString('latin1');
    if (!head.startsWith(':')) {
      const id = /^[0-9a-f]{40,64}/.exec(head);
      if (!id || !onCommit) throw new PrivacyError('unexpected output of git');
      commit = id[0];
      continue;
    }
    const [, mode, , oid, status] = head.slice(1).split(' ');
    i += 1;
    if (!parts[i] || !status) throw new PrivacyError('unexpected output of git');
    entries.push({ mode, oid, status: status[0], commit, ...decode(parts[i]) });
  }
  return entries;
}

// ---------------------------------------------------------------- config

function loadConfig() {
  let config;
  try {
    config = JSON.parse(readFileSync(path.join(here, 'config.json'), 'utf8'));
  } catch {
    throw new PrivacyError('config.json cannot be read');
  }
  const ok =
    Array.isArray(config.authors) &&
    config.authors.every((a) => a && typeof a.name === 'string' && typeof a.email === 'string') &&
    Array.isArray(config.binaryTypes) &&
    config.binaryTypes.every((t) => typeof t === 'string') &&
    Array.isArray(config.exceptions) &&
    config.exceptions.every((e) => e && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(e.object) && typeof e.rule === 'string');
  if (!ok) throw new PrivacyError('config.json is not valid');
  return config;
}

/** Folders the word list must not be in. */
function repositoryDirs() {
  const dirs = [path.resolve(here, '../..')];
  const top = gitMaybe(['rev-parse', '--show-toplevel']);
  const common = gitMaybe(['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (top) dirs.push(top);
  if (common) {
    dirs.push(common);
    for (const line of (gitMaybe(['worktree', 'list', '--porcelain']) ?? '').split('\n')) {
      if (line.startsWith('worktree ')) dirs.push(line.slice('worktree '.length));
    }
  }
  return dirs;
}

// ---------------------------------------------------------------- report

const display = (name) => (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(name) ? JSON.stringify(name) : name);

class Report {
  constructor(config, terms) {
    this.config = config;
    this.terms = terms;
    this.findings = new Set();
    this.excused = 0;
    this.files = 0;
    this.exceptions = new Set(config.exceptions.map((e) => `${e.object}:${e.rule}`));
  }

  add(where, rule, oid) {
    if (oid && !NEVER_ALLOWED.has(rule) && this.exceptions.has(`${oid}:${rule}`)) this.excused += 1;
    else this.findings.add(`${where} ${rule}`);
  }

  file({ path: name, valid = true, mode, oid, object }, prefix = '') {
    this.files += 1;
    const result = scanFile(
      { path: name, mode, content: object?.content ?? undefined, size: object?.size ?? 0 },
      { terms: this.terms, binaryTypes: this.config.binaryTypes },
    );
    this.excused += result.allowed;
    const hidden = !valid || result.findings.some((f) => f.where === 'path');
    const label = prefix + (hidden ? `file name #${this.files}` : display(name));
    if (!valid) this.add(label, 'unreadable', oid);
    for (const f of result.findings) this.add(f.line ? `${label}:${f.line}` : label, f.rule, oid);
  }

  text(label, text, oid) {
    const result = scanText(text, { terms: this.terms });
    this.excused += result.allowed;
    for (const f of result.findings) this.add(`${label}:${f.line}`, f.rule, oid);
  }

  name(label, name, oid) {
    for (const rule of scanName(name, { terms: this.terms })) this.add(label, rule, oid);
  }

  identity(label, name, email, oid) {
    if (!this.config.authors.some((a) => a.name === name && a.email === email)) this.add(label, 'identity', oid);
    // Accepting another author accepts the address that comes with the name.
    const accepted = oid && this.exceptions.has(`${oid}:identity`);
    for (const rule of scanName(`${name} <${email}>`, { terms: this.terms })) {
      if (rule === 'email' && accepted) this.excused += 1;
      else this.add(label, rule, oid);
    }
  }

  print() {
    const all = [...this.findings];
    if (all.length) {
      console.error(`privacy: blocked, ${all.length} finding(s)`);
      for (const line of all.slice(0, 100)) console.error(`  ${line}`);
      if (all.length > 100) console.error(`  and ${all.length - 100} more`);
    }
    if (this.excused) console.error(`privacy: ${this.excused} exception(s) used (privacy-allow or config.json)`);
  }
}

// ---------------------------------------------------------------- commits, tags, trees

// Only real armour at the very end: base64 lines, nothing a sentence fits into.
const SIGNATURE = /-----BEGIN (PGP|SSH) SIGNATURE-----\n\n?(?:[A-Za-z0-9+/=]{1,100}\n)+-----END \1 SIGNATURE-----\n?$/;

/** Headers and message of a commit or tag object. */
function parseObject(content) {
  const { text, valid } = decode(content);
  const split = text.indexOf('\n\n');
  const headers = [];
  for (const line of (split < 0 ? text : text.slice(0, split)).split('\n')) {
    if (line.startsWith(' ') && headers.length) headers.at(-1)[1] += `\n${line.slice(1)}`;
    else headers.push([line.split(' ')[0], line.slice(line.indexOf(' ') + 1)]);
  }
  const message = split < 0 ? '' : text.slice(split + 2).replace(SIGNATURE, '');
  return { headers, message, valid };
}

function parseIdentity(value) {
  const match = /^(.*?) ?<(.*)>(?: \d+ [+-]\d+)?$/.exec(value ?? '');
  return match ? { name: match[1], email: match[2] } : { name: value ?? '', email: '' };
}

function checkCommits(report, commits, identityApplies = () => true) {
  if (!commits.length) return;
  const objects = readObjects(commits);
  for (const oid of commits) {
    const label = `commit ${oid.slice(0, 7)}`;
    const { headers, message, valid } = parseObject(objects.get(oid).content);
    if (!valid) report.add(label, 'unreadable', oid);
    for (const [key, value] of headers) {
      if (key === 'author' || key === 'committer') {
        const { name, email } = parseIdentity(value);
        if (identityApplies(oid)) report.identity(`${label} ${key}`, name, email, oid);
        else report.name(`${label} ${key}`, name, oid);
      } else if (!['tree', 'parent', 'gpgsig', 'gpgsig-sha256'].includes(key)) {
        report.text(`${label} header`, value.replace(SIGNATURE, ''), oid);
      }
    }
    report.text(`${label} message`, message, oid);
  }

  const out = git(
    ['diff-tree', '--stdin', '--root', '-r', '-m', '--no-renames', '--no-abbrev', '-z', '--raw', '--ignore-submodules=none'],
    { input: `${commits.join('\n')}\n` },
  );
  const unique = new Map();
  for (const entry of rawEntries(out, true)) {
    const key = `${entry.mode} ${entry.oid} ${entry.text}`;
    if (entry.status !== 'D' && !unique.has(key)) unique.set(key, entry);
  }
  checkFiles(report, [...unique.values()]);
}

function checkFiles(report, entries) {
  const blobs = readObjects([...new Set(entries.filter((e) => e.mode !== '160000').map((e) => e.oid))]);
  for (const e of entries) {
    const prefix = e.commit ? `commit ${e.commit.slice(0, 7)} ` : (e.prefix ?? '');
    report.file({ path: e.text, valid: e.valid, mode: e.mode, oid: e.oid, object: blobs.get(e.oid) }, prefix);
  }
}

/** Follows a pushed object: tags, then commits, trees and files. */
function followObject(report, start, tips) {
  let oid = start;
  for (;;) {
    const type = gitText(['cat-file', '-t', oid]);
    if (type === 'commit') {
      tips.push(oid);
      return;
    }
    const label = `${type} ${oid.slice(0, 7)}`;
    if (type === 'tag') {
      const { headers, message, valid } = parseObject(git(['cat-file', 'tag', oid]));
      const header = Object.fromEntries(headers);
      if (!valid) report.add(label, 'unreadable', oid);
      report.name(`${label} name`, header.tag ?? '', oid);
      if (header.tagger) {
        const { name, email } = parseIdentity(header.tagger);
        report.identity(`${label} tagger`, name, email, oid);
      }
      report.text(`${label} message`, message, oid);
      if (!/^[0-9a-f]{40,64}$/.test(header.object ?? '')) throw new PrivacyError('a tag could not be read');
      oid = header.object;
    } else if (type === 'blob') {
      report.file({ path: 'tagged-file', mode: '100644', oid, object: readObjects([oid]).get(oid) }, `${label} `);
      return;
    } else if (type === 'tree') {
      const entries = zeroTerminated(git(['ls-tree', '-r', '-z', '--full-tree', oid])).map((part) => {
        const tab = part.indexOf(9);
        const [mode, , id] = part.toString('latin1', 0, tab).split(' ');
        return { mode, oid: id, prefix: `${label} `, ...decode(part.subarray(tab + 1)) };
      });
      checkFiles(report, entries);
      return;
    } else throw new PrivacyError('an unknown object is being pushed');
  }
}

/** Commits reachable from `tips` and from none of `known`. */
function revList(tips, known = []) {
  if (!tips.length) return [];
  const input = [...tips, ...known.map((oid) => `^${oid}`)].join('\n');
  return gitText(['rev-list', '--stdin'], { input: `${input}\n` }).split('\n').filter(Boolean);
}

// ---------------------------------------------------------------- commands

function checkStaged(report) {
  const head =
    gitMaybe(['rev-parse', '-q', '--verify', 'HEAD^{commit}']) ?? gitText(['hash-object', '-t', 'tree', '--stdin'], { input: '' });
  const out = git([
    'diff-index', '--cached', '--raw', '-z', '--no-renames', '--no-abbrev', '--ignore-submodules=none',
    // "git add -N" only announces a file; nothing of it is committed.
    '--ita-invisible-in-index', head, '--',
  ]);
  const entries = rawEntries(out).filter((e) => e.status !== 'D');
  for (const e of entries.filter((x) => ZERO.test(x.oid))) {
    report.add(`unmerged file #${entries.indexOf(e) + 1}`, 'unreadable');
  }
  checkFiles(report, entries.filter((e) => !ZERO.test(e.oid)));
  for (const who of ['AUTHOR', 'COMMITTER']) {
    const { name, email } = parseIdentity(gitText(['var', `GIT_${who}_IDENT`]));
    report.identity(`${who.toLowerCase()} identity`, name, email);
  }
}

/** The message as Git will keep it: without template comments and the diff of `commit -v`. */
function cleanedMessage(text) {
  let lines = splitLines(text);
  // Git sets GIT_EDITOR=: when no editor was used; then it keeps every line.
  if (process.env.GIT_EDITOR === ':') return lines.join('\n');
  const cleanup = gitMaybe(['config', '--get', 'commit.cleanup']) ?? 'default';
  if (!['default', 'strip', 'scissors'].includes(cleanup)) return lines.join('\n');
  const comment =
    gitMaybe(['config', '--get', 'core.commentString']) ?? gitMaybe(['config', '--get', 'core.commentChar']) ?? '#';
  if (comment === 'auto' || comment === '') return lines.join('\n');
  const cut = lines.indexOf(`${comment} ------------------------ >8 ------------------------`);
  if (cut >= 0 && (cleanup === 'scissors' || lines.slice(cut + 1).some((l) => l.startsWith('diff --git ')))) {
    lines = lines.slice(0, cut);
  }
  if (cleanup !== 'scissors') lines = lines.map((l) => (l.startsWith(comment) ? '' : l));
  return lines.join('\n');
}

function checkMessage(report, file) {
  if (!file) throw new PrivacyError('no message file given');
  const { text, valid } = decode(readFileSync(file));
  if (!valid) report.add('message', 'unreadable');
  report.text('message', cleanedMessage(text));
}

/** What the remote holds right now; tracking refs can be out of date. */
function remoteHeads(url) {
  if (!url) return [];
  try {
    return gitText(['ls-remote', '--quiet', '--', url], { timeout: 60_000, env: { GIT_TERMINAL_PROMPT: '0' } })
      .split('\n')
      .map((line) => line.split('\t')[0])
      .filter(Boolean);
  } catch {
    return []; // Then everything is checked.
  }
}

function pushUpdates() {
  const updates = [];
  for (const line of decode(readFileSync(0)).text.split('\n')) {
    if (!line) continue;
    const parts = line.split(' ');
    // The local name may hold spaces, as in "HEAD@{1 hour ago}"; the other three cannot.
    const [localOid, remoteRef, remoteOid] = parts.slice(-3);
    if (parts.length < 4 || !/^[0-9a-f]{40,64}$/.test(localOid) || !/^[0-9a-f]{40,64}$/.test(remoteOid)) {
      throw new PrivacyError('unexpected input from git');
    }
    updates.push({ localOid, remoteRef, remoteOid });
  }
  return updates;
}

/** Those of the ids that are commits this repository has. */
function presentCommits(oids) {
  const wanted = [...new Set(oids)].filter((oid) => !ZERO.test(oid));
  if (!wanted.length) return [];
  const input = wanted.map((oid) => `${oid}^{commit}`).join('\n');
  return gitText(['cat-file', '--batch-check'], { input: `${input}\n` })
    .split('\n')
    .map((line) => line.split(' '))
    .filter(([, type]) => type === 'commit')
    .map(([oid]) => oid);
}

function checkPush(report, updates, url) {
  const live = updates.filter((u) => !ZERO.test(u.localOid));
  const elsewhere = presentCommits([...remoteHeads(url), ...updates.map((u) => u.remoteOid)]);
  const commits = new Set();
  for (const { localOid, remoteRef, remoteOid } of live) {
    const kind = remoteRef.startsWith('refs/heads/') ? 'branch' : remoteRef.startsWith('refs/tags/') ? 'tag' : 'ref';
    report.name(`${kind} name`, remoteRef.replace(/^refs\/(?:heads|tags)\//, ''));
    const tips = [];
    followObject(report, localOid, tips);
    // Into main, everything new to main is checked again, also what another
    // branch already holds: the word list may have grown since.
    const known = remoteRef === 'refs/heads/main' ? presentCommits([remoteOid]) : elsewhere;
    for (const oid of revList(tips, known)) commits.add(oid);
  }
  checkCommits(report, [...commits]);
}

function requireFullHistory() {
  if (gitText(['rev-parse', '--is-shallow-repository']) !== 'false') {
    throw new PrivacyError('the clone is shallow, so the history cannot be checked');
  }
}

function checkHistory(report, revision, identityApplies) {
  if (!revision) throw new PrivacyError('no commit given');
  requireFullHistory();
  const oid = gitText(['rev-parse', '--verify', '--end-of-options', revision]);
  const tips = [];
  followObject(report, oid, tips);
  checkCommits(report, revList(tips), identityApplies);
}

function checkTextFile(report, file) {
  if (!file) throw new PrivacyError('no file given');
  const { text, valid } = decode(readFileSync(file === '-' ? 0 : file));
  if (!valid || text.includes('\0')) report.add('text', 'unreadable');
  report.text('text', text);
}

/** The online check. What it prints is public: only "pass" or "fail". */
function checkEvent(config) {
  const env = process.env;
  // Events a stranger can trigger at will would let them guess listed words.
  if (!['push', 'pull_request', 'workflow_dispatch', 'schedule'].includes(env.GITHUB_EVENT_NAME)) {
    throw new PrivacyError('this event is not checked');
  }
  const payload = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const dependabot = env.GITHUB_ACTOR === 'dependabot[bot]';
  let head = env.GITHUB_SHA;
  let fork = false;
  let trusted = true;
  let base = null;
  let texts = [];

  if (env.GITHUB_EVENT_NAME === 'pull_request') {
    const pr = payload.pull_request;
    fork = pr.head.repo?.full_name !== payload.repository.full_name;
    trusted = !fork && ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(pr.author_association);
    head = pr.head.sha;
    base = pr.base?.sha;
    texts = [
      ['pull request title', pr.title],
      ['pull request body', pr.body],
      ['pull request branch', pr.head.ref],
    ];
  } else if (env.GITHUB_EVENT_NAME === 'push') {
    if (payload.deleted) return true;
    fork = payload.repository.fork === true;
    head = payload.after;
    texts = [['ref name', payload.ref.replace(/^refs\/(?:heads|tags)\//, '')]];
  }

  const secret = env.PRIVACY_TERMS;
  if (!secret && !fork && !dependabot) throw new PrivacyError('the secret PRIVACY_TERMS is missing');
  const report = new Report(config, secret && trusted ? parseTerms(secret) : null);

  for (const [label, text] of texts) if (text) report.text(label, String(text));

  // A stranger's own commits carry their own name; commits already here must not.
  let identityApplies;
  if (fork) {
    const own = new Set(base ? revList([base]) : []);
    identityApplies = (oid) => own.has(oid);
  }
  checkHistory(report, head, identityApplies);
  return report.findings.size === 0;
}

// ---------------------------------------------------------------- main

function main([command, ...args]) {
  if (command === 'event') {
    let passed = false;
    try {
      passed = checkEvent(loadConfig());
    } catch {
      passed = false;
    }
    console.log(passed ? 'pass' : 'fail');
    return passed ? 0 : 1;
  }

  const commands = {
    staged: checkStaged,
    message: (report) => checkMessage(report, args[0]),
    push: null,
    history: (report) => checkHistory(report, args[0]),
    text: (report) => checkTextFile(report, args[0]),
  };
  if (!Object.hasOwn(commands, command)) throw new PrivacyError('unknown command');

  let run = commands[command];
  if (command === 'push') {
    const updates = pushUpdates();
    // Deleting is how a leaked name is cleaned up: always allowed.
    if (updates.every((u) => ZERO.test(u.localOid))) return 0;
    run = (report) => checkPush(report, updates, args[1]);
  }
  const report = new Report(loadConfig(), loadTerms({ forbidden: repositoryDirs() }));
  run(report);
  report.print();
  return report.findings.size ? 1 : 0;
}

function fail(error) {
  const reason = error instanceof PrivacyError ? error.message : `internal error (${error?.code ?? error?.name})`;
  console.error(`privacy: ${reason}; blocked`);
  process.exit(2);
}

process.on('uncaughtException', fail);

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  fail(error);
}
