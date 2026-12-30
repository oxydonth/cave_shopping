// Claude Code rule, run before shell commands (PreToolUse). It reads the hook
// input from standard input. Exit 0: no objection. Exit 2: refused, reason on
// stderr. It works on parsed arguments, so a commit message may name a flag.
// It is a guard rail for an honest agent, not a sandbox.

// Whatever goes wrong below, including a crash, the command is refused.
process.exitCode = 2;

class Refused extends Error {}
const refuse = (reason) => {
  throw new Refused(reason);
};

// ---------------------------------------------------------------- shell parser

/**
 * Splits a shell command into simple commands. A word is
 * { text, dynamic, expandsFirst }: `dynamic` when the shell would change it
 * (variable, substitution, glob, braces), `expandsFirst` when it starts with an
 * unquoted expansion and so could turn into an option.
 */
function parseShell(source, commands = [], depth = 0) {
  if (depth > 8) refuse('the command is nested too deeply to check');
  let at = 0;
  let command;
  let pending = []; // heredocs whose body starts at the next newline
  let nextPiped = false;

  const fresh = () => ({ words: [], redirects: [], heredocs: [], strings: [], piped: nextPiped });
  const finish = (piped = false) => {
    if (command.words.length || command.redirects.length || command.heredocs.length) commands.push(command);
    nextPiped = piped;
    command = fresh();
  };
  command = fresh();

  const inner = (text) => parseShell(text, commands, depth + 1);

  /** Reads from after "(" to the matching ")", returning the text between. */
  function parenthesised() {
    const from = at;
    let open = 1;
    while (at < source.length) {
      const c = source[at];
      if (c === '\\') at += 2;
      else if (c === "'") at = closing("'", at + 1) + 1;
      else if (c === '"') {
        at += 1;
        while (at < source.length && source[at] !== '"') at += source[at] === '\\' ? 2 : 1;
        at += 1;
      } else if (source.startsWith('<<', at) && source[at + 2] !== '<') {
        // A heredoc body may hold quotes and brackets: skip it whole.
        const m = /^<<-?[ \t]*(\\?)(['"]?)([A-Za-z_][\w.\-]*)\2/.exec(source.slice(at));
        if (!m) at += 2;
        else {
          const end = new RegExp(`\\n\\t*${m[3].replace(/[.\-]/g, '\\$&')}(?=\\n|\\)|$)`).exec(source.slice(at));
          at = end ? at + end.index + end[0].length : source.length;
        }
      } else {
        if (c === '(') open += 1;
        if (c === ')' && (open -= 1) === 0) {
          at += 1;
          return source.slice(from, at - 1);
        }
        at += 1;
      }
    }
    return refuse('a bracket is not closed');
  }

  function closing(quote, from) {
    const end = source.indexOf(quote, from);
    if (end < 0) refuse('a quote is not closed');
    return end;
  }

  /** An expansion starting with "$" or "`"; returns its source, or null for a plain "$". */
  function expansion() {
    const from = at;
    if (source[at] === '`') {
      at += 1;
      let body = '';
      while (at < source.length && source[at] !== '`') {
        if (source[at] === '\\' && '`\\$'.includes(source[at + 1])) at += 1;
        body += source[at++];
      }
      if (at >= source.length) refuse('a backtick is not closed');
      at += 1;
      inner(body);
    } else if (source.startsWith('$(', at)) {
      at += 2;
      inner(parenthesised());
    } else if (source.startsWith('${', at)) {
      let open = 0;
      at += 1;
      do {
        if (source[at] === '{') open += 1;
        if (source[at] === '}') open -= 1;
        if (source.startsWith('$(', at) || source[at] === '`') expansion();
        else at += 1;
      } while (open > 0 && at < source.length);
    } else {
      const m = /^\$(?:[A-Za-z_]\w*|[0-9@*#?$!\-])/.exec(source.slice(at));
      if (!m) return null;
      at += m[0].length;
    }
    return source.slice(from, at);
  }

  const ANSI = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"' };

  function word() {
    let text = '';
    let dynamic = false;
    let expandsFirst = false;
    let braces = '';
    const take = (quoted) => {
      const first = text === '';
      const value = expansion();
      if (value === null) {
        text += source[at++];
        return;
      }
      text += value;
      dynamic = true;
      if (first && !quoted) expandsFirst = true;
    };

    while (at < source.length && !/[\s;&|()<>]/.test(source[at])) {
      const c = source[at];
      if (c === '\\') {
        if (source[at + 1] !== '\n') text += source[at + 1] ?? '';
        at += 2;
      } else if (c === "'") {
        const end = closing("'", at + 1);
        text += source.slice(at + 1, end);
        at = end + 1;
      } else if (source.startsWith("$'", at)) {
        at += 2;
        while (at < source.length && source[at] !== "'") {
          if (source[at] === '\\') {
            const hex = /^\\(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|([0-7]{1,3}))/.exec(source.slice(at));
            if (hex) {
              text += String.fromCodePoint(parseInt(hex[1] ?? hex[2] ?? hex[3], hex[3] ? 8 : 16));
              at += hex[0].length;
            } else {
              text += ANSI[source[at + 1]] ?? source[at + 1];
              at += 2;
            }
          } else text += source[at++];
        }
        if (at >= source.length) refuse('a quote is not closed');
        at += 1;
      } else if (c === '"' || source.startsWith('$"', at)) {
        at += c === '"' ? 1 : 2;
        while (at < source.length && source[at] !== '"') {
          if (source[at] === '\\' && '$`"\\\n'.includes(source[at + 1])) {
            if (source[at + 1] !== '\n') text += source[at + 1];
            at += 2;
          } else if (source[at] === '$' || source[at] === '`') take(true);
          else text += source[at++];
        }
        if (at >= source.length) refuse('a quote is not closed');
        at += 1;
      } else if (c === '$' || c === '`') take(false);
      else {
        if (c === '*' || c === '?') dynamic = true;
        if (c === '{' || c === '}' || c === ',' || c === '.') braces += c;
        if (c === '[' && /^\[[^\s;&|]*\]/.test(source.slice(at))) braces += '[';
        text += c;
        at += 1;
      }
    }
    if (/\{.*(?:,|\.\.).*\}/.test(braces)) {
      dynamic = true;
      // "{-n,-q}" turns into options.
      if (/^(?:\{|-[^=]*\{)/.test(text)) expandsFirst = true;
    }
    if (braces.includes('[') && text.length > 1) dynamic = true;
    return { text, dynamic, expandsFirst };
  }

  function heredocBodies() {
    for (const doc of pending) {
      const lines = [];
      for (;;) {
        if (at >= source.length) break;
        let end = source.indexOf('\n', at);
        if (end < 0) end = source.length;
        const line = source.slice(at, end);
        at = end + 1;
        if ((doc.tabs ? line.replace(/^\t+/, '') : line) === doc.end) break;
        lines.push(line);
      }
      doc.body = lines.join('\n');
      // An unquoted heredoc runs the substitutions inside it.
      if (!doc.quoted) {
        for (const m of doc.body.matchAll(/(?<!\\)(\$\(|`)/g)) {
          if (m[1] === '`') {
            const end = doc.body.indexOf('`', m.index + 1);
            if (end > 0) inner(doc.body.slice(m.index + 1, end));
          } else {
            const rest = doc.body.slice(m.index + 2);
            const close = rest.lastIndexOf(')');
            if (close >= 0) inner(rest.slice(0, close));
          }
        }
      }
    }
    pending = [];
  }

  while (at < source.length) {
    const c = source[at];
    const rest = source.slice(at, at + 4);
    let m;
    if (c === ' ' || c === '\t' || c === '\r') at += 1;
    else if (source.startsWith('\\\n', at)) at += 2;
    else if (c === '#') {
      const end = source.indexOf('\n', at);
      at = end < 0 ? source.length : end;
    } else if (c === '\n') {
      at += 1;
      finish();
      heredocBodies();
    } else if ((m = /^(?:\|\||&&|;;|\|&|\||;|&(?!>))/.exec(rest))) {
      at += m[0].length;
      finish(m[0] === '|' || m[0] === '|&');
    } else if (c === '(' || c === ')') {
      at += 1;
      finish();
    } else if ((m = /^(?:<\(|>\()/.exec(rest))) {
      at += 2;
      inner(parenthesised());
      command.words.push({ text: '<(...)', dynamic: true, expandsFirst: false });
    } else if ((m = /^(?:[0-9]+)?(<<<|<<-|<<|>>|>\||>&|<&|&>>|&>|<>|<|>)/.exec(source.slice(at, at + 8)))) {
      at += m[0].length;
      while (source[at] === ' ' || source[at] === '\t') at += 1;
      const operator = m[1];
      if (operator === '<<' || operator === '<<-') {
        const raw = /^[^\s;&|()<>]+/.exec(source.slice(at))?.[0] ?? refuse('a heredoc has no end word');
        at += raw.length;
        const doc = { end: raw.replace(/['"\\]/g, ''), quoted: /['"\\]/.test(raw), tabs: operator === '<<-', body: '' };
        pending.push(doc);
        command.heredocs.push(doc);
      } else if (operator === '<<<') command.strings.push(word());
      else command.redirects.push({ operator, target: word() });
    } else command.words.push(word());
  }
  finish();
  heredocBodies();
  return commands;
}

// ---------------------------------------------------------------- analysis

const base = (name) => name.split('/').at(-1);
const RESERVED = new Set(['if', 'then', 'elif', 'else', 'fi', 'do', 'done', 'while', 'until', '!', 'time', 'coproc', '{', '}', 'esac']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash', 'fish']);
const ASSIGNMENT = /^([A-Za-z_]\w*)(?:\[[^\]]*\])?\+?=/;
/** These change which word list or which Git settings a commit sees. */
const ALWAYS_FORBIDDEN = /^(?:CAVE_PRIVACY_TERMS_FILE|GIT_CONFIG\w*)$/;
const FORBIDDEN_WITH_GIT = new Set(['HOME', 'XDG_CONFIG_HOME', 'GIT_DIR', 'GIT_COMMON_DIR']);
const GIT_INTERNALS = /(?:^|\/)\.git\/(?:config|hooks)(?:$|[/.])|(?:^|\/)\.git\/?$/;

function forbidName(name, state) {
  if (ALWAYS_FORBIDDEN.test(name)) refuse(`setting ${name} is not allowed`);
  if (FORBIDDEN_WITH_GIT.has(name)) state.changed.add(name);
}

async function analyse(source, state, depth = 0) {
  if (depth > 6) refuse('the command is nested too deeply to check');
  for (const command of parseShell(source)) await analyseCommand(command, state, depth);
}

// Commands `find -exec` can run on any file without changing it.
const READERS = new Set(
  'basename cat cksum cmp diff dirname du echo egrep fgrep file grep head ls md5sum printf readlink realpath rg sha1sum sha256sum stat tail test wc'.split(' '),
);
const FIND_WRITES = /^-(?:delete|fls|fprint0?|fprintf)$/;
const FIND_RUNS = /^-(?:exec|execdir|ok|okdir)$/;
const FIND_MATCHES = /^-i?(?:path|wholename|name)$/;

/** Whether the `find` with these arguments may change what it finds. */
const findChanges = (texts) =>
  texts.some((t, i) => FIND_WRITES.test(t) || (FIND_RUNS.test(t) && !READERS.has((texts[i + 1] ?? '').split('/').at(-1))));

/** Whether the argument at `i` is a pattern that `find` leaves alone. */
function findSkips(texts, i) {
  if (!FIND_MATCHES.test(texts[i - 1] ?? '')) return false;
  // With -delete or -depth, -prune does nothing.
  if (texts.some((t) => t === '-delete' || t === '-depth')) return false;
  const negated = texts[i - 2] === '!' || texts[i - 2] === '-not';
  if (negated) return !texts.some((t) => t === '-o' || t === '-or' || t === ',');
  let k = i + 1;
  while (texts[k] === '-o' && FIND_MATCHES.test(texts[k + 1] ?? '')) k += 3;
  if (texts[k] === ')') k += 1;
  return texts[k] === '-prune' && texts[k + 1] === '-o';
}

async function analyseCommand(command, state, depth) {
  let words = [...command.words];
  // Also as seen from the current folder, which may be inside .git.
  const inGit = (text) => GIT_INTERNALS.test(text) || (state.cwd !== null && GIT_INTERNALS.test(state.resolve(state.cwd, text)));
  for (const redirect of command.redirects) {
    const { text } = redirect.target;
    if (redirect.operator.includes('>') && !/^(?:\d+|-)$/.test(text) && inGit(text)) {
      refuse('writing into .git/config or .git/hooks is not allowed');
    }
  }
  while (words.length && RESERVED.has(words[0].text)) words.shift();
  if (words[0]?.text === 'function') words = words.slice(2);
  while (words.length && RESERVED.has(words[0].text)) words.shift();
  while (words.length && ASSIGNMENT.test(words[0].text)) forbidName(ASSIGNMENT.exec(words.shift().text)[1], state);
  if (words[0]?.text === 'for' && words[1]) forbidName(words[1].text, state);
  if (!words.length) return;

  if (words[0].dynamic && words[0].text !== '[' && words[0].text !== '[[') {
    const all = words.map((w) => w.text).join(' ');
    if (/(?:\bgit\b|\bgh\b|\bcommit\b|\bpush\b|--no-verify|commit-tree|hookspath)/i.test(all)) {
      refuse('a command name built from a variable or substitution cannot be checked; write it out');
    }
    return;
  }
  const name = base(words[0].text);
  const args = words.slice(1);

  if (['export', 'declare', 'typeset', 'readonly', 'local', 'read', 'printf'].includes(name)) {
    for (const [i, w] of args.entries()) {
      if (name === 'printf' && args[i - 1]?.text !== '-v') continue;
      forbidName(w.text.split(/\+?=/)[0], state);
    }
    return;
  }
  if (name === 'cd' || name === 'pushd' || name === 'popd') {
    const target = args.find((w) => !/^-[LPe@]+$/.test(w.text));
    if (name === 'popd' || target?.dynamic || target?.text === '-') state.cwd = null;
    else if (state.cwd !== null) {
      state.cwd = state.resolve(state.cwd, target ? expandHome(target.text) : state.home);
    }
    return;
  }

  // Programs that run another command.
  const wrappers = {
    env: ['-u', '-C', '--unset', '--chdir'],
    command: [],
    builtin: [],
    exec: ['-a'],
    nohup: [],
    setsid: [],
    nice: ['-n'],
    ionice: ['-c', '-n'],
    stdbuf: ['-i', '-o', '-e'],
    timeout: ['-s', '-k', '--signal', '--kill-after'],
    sudo: ['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U'],
    doas: ['-u', '-C'],
    chronic: [],
    xargs: ['-I', '-n', '-P', '-L', '-d', '-a', '-E', '-s'],
    flock: ['-w', '-E', '--timeout'],
    'ssh-agent': ['-a', '-t', '-E', '-P'],
    busybox: [],
    taskset: [],
    unbuffer: [],
  };
  if (Object.hasOwn(wrappers, name)) {
    // These take one argument of their own before the command.
    let own = ['timeout', 'flock', 'taskset'].includes(name) ? 1 : 0;
    let i = 0;
    for (; i < args.length; i += 1) {
      const text = args[i].text;
      if (name === 'command' && /^-[a-zA-Z]*[vV]/.test(text)) return;
      if (name === 'env' && (text === '-S' || text.startsWith('--split-string'))) {
        const script = text.includes('=') ? text.slice(text.indexOf('=') + 1) : args[i + 1]?.text;
        return analyse(`env ${script ?? ''} ${args.slice(i + 2).map((w) => w.text).join(' ')}`, state, depth + 1);
      }
      if (name === 'env' && ASSIGNMENT.test(text)) forbidName(ASSIGNMENT.exec(text)[1], state);
      else if (name === 'env' && (text === '-u' || text === '--unset')) i += 1;
      else if (name === 'env' && (text === '-C' || text === '--chdir')) {
        state.cwd = state.cwd === null || !args[i + 1] ? null : state.resolve(state.cwd, args[i + 1].text);
        i += 1;
      } else if (name === 'flock' && (text === '-c' || text === '--command')) {
        return analyse(args[i + 1]?.text ?? '', state, depth + 1);
      } else if (text.startsWith('-')) i += wrappers[name].includes(text) ? 1 : 0;
      else if (own) own = 0;
      else break;
    }
    const rest = args.slice(i);
    // xargs adds arguments that cannot be seen here.
    if (name === 'xargs' && rest.length) rest.push({ text: '<input>', dynamic: true, expandsFirst: false, appended: true });
    return analyseCommand({ ...command, words: rest, redirects: [] }, state, depth);
  }
  if (name === 'find') {
    const texts = args.map((w) => w.text);
    if (findChanges(texts) && texts.some((t, i) => !t.startsWith('-') && inGit(t) && !findSkips(texts, i))) {
      refuse('changing .git/config or .git/hooks is not allowed');
    }
    for (let i = 0; i < args.length; i += 1) {
      if (!/^-(?:exec|execdir|ok|okdir)$/.test(args[i].text)) continue;
      let end = i + 1;
      while (end < args.length && args[end].text !== ';' && args[end].text !== '+') end += 1;
      await analyseCommand({ ...command, words: args.slice(i + 1, end), redirects: [] }, state, depth);
      i = end;
    }
    return;
  }

  // These hand a text to a shell in their own way.
  if (['watch', 'parallel', 'su', 'runuser', 'script'].includes(name)) {
    if (/\bgit\b|\bgh\b|--no-verify/.test(args.map((w) => w.text).join(' '))) {
      refuse(`what ${name} runs cannot be checked; run the command directly`);
    }
    return;
  }
  if ((SHELLS.has(name) || name === 'source' || name === '.') && args.some((w) => w.text === '<(...)')) {
    refuse('a shell reading its script from input cannot be checked');
  }

  if (SHELLS.has(name)) {
    const flag = args.findIndex((w) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(w.text));
    if (flag >= 0) {
      const script = args.slice(flag + 1).find((w) => !w.text.startsWith('-'));
      if (!script) return;
      if (script.dynamic && !/^\$\(cat <</.test(script.text)) {
        refuse('a shell script built from variables cannot be checked; write it out');
      }
      return analyse(script.text, state, depth + 1);
    }
    if (args.some((w) => !w.text.startsWith('-'))) return; // a script file
    if (args.some((w) => w.text === '--version' || w.text === '--help')) return;
    if (command.heredocs.length || command.strings.length) {
      for (const doc of command.heredocs) await analyse(doc.body, state, depth + 1);
      for (const w of command.strings) {
        if (w.dynamic) refuse('a shell script built from variables cannot be checked; write it out');
        await analyse(w.text, state, depth + 1);
      }
      return;
    }
    if (command.piped || command.redirects.some((r) => r.operator === '<')) {
      refuse('a shell reading its script from input cannot be checked');
    }
    return;
  }
  if (name === 'eval' || name === 'trap' || name === 'alias') {
    let scripts = [args];
    if (name === 'trap') scripts = [args.filter((w) => !w.text.startsWith('-')).slice(0, 1)];
    if (name === 'alias') {
      scripts = args.filter((w) => w.text.includes('=')).map((w) => [{ ...w, text: w.text.slice(w.text.indexOf('=') + 1) }]);
    }
    for (const parts of scripts) {
      if (name === 'eval' && parts.some((w) => w.dynamic)) refuse('eval of variables or substitutions cannot be checked');
      await analyse(parts.map((w) => w.text).join(' '), state, depth + 1);
    }
    return;
  }

  if (name === 'curl' || name === 'wget') return analyseDownload(name, args);
  if (name === 'git-lfs' && args[0]?.text === 'push') refuse('git lfs push sends files around the hooks');
  if (name === 'git' || name === 'git.exe') return analyseGit(args, state, depth);
  if (/^git-(?:commit|push|commit-tree|send-pack|config)$/.test(name)) {
    return analyseGit([{ text: name.slice(4), dynamic: false }, ...args], state, depth);
  }
  if (name === 'gh') return analyseGh(args, command, state);

  const writes =
    ['rm', 'mv', 'cp', 'chmod', 'chown', 'tee', 'truncate', 'ln', 'install', 'rmdir', 'shred', 'unlink', 'dd'].includes(name) ||
    ((name === 'sed' || name === 'perl') && args.some((w) => /^-[a-zA-Z]*i|^--in-place/.test(w.text)));
  if (writes) {
    for (const w of args) {
      if (inGit(w.text.replace(/^of=/, ''))) refuse('changing .git/config or .git/hooks is not allowed');
    }
  }
}

const expandHome = (text) => text.replace(/^~(?=$|\/)/, process.env.HOME ?? '~');

// ---------------------------------------------------------------- git

/** Long options of commit and push that take the next argument as their value. */
const COMMIT_VALUES = new Set([
  '--message', '--file', '--author', '--date', '--reuse-message', '--reedit-message', '--fixup', '--squash',
  '--template', '--trailer', '--pathspec-from-file', '--cleanup',
]);
const PUSH_VALUES = new Set(['--push-option', '--repo', '--receive-pack', '--exec', '-o']);
const isNoVerify = (text) => text.length >= '--no-v'.length && '--no-verify'.startsWith(text);
const BUILTINS = new Set(
  ('add am apply archive bisect blame branch bundle cat-file check-ignore checkout cherry cherry-pick clean clone ' +
    'describe diff diff-index diff-tree fetch for-each-ref format-patch fsck gc grep hash-object help init log ls-files ' +
    'ls-remote ls-tree merge merge-base mv name-rev notes pull range-diff rebase reflog remote repack reset restore ' +
    'rev-list rev-parse revert rm shortlog show show-ref sparse-checkout stash status submodule subtree switch ' +
    'symbolic-ref tag update-index update-ref var verify-commit version whatchanged worktree write-tree').split(' '),
);

/** The arguments that are options or paths, without the values of options. */
function optionWords(args, longValues, shortValues) {
  const options = [];
  for (let i = 0; i < args.length; i += 1) {
    const { text } = args[i];
    if (text === '--') break;
    options.push(args[i]);
    if (longValues.has(text)) i += 1;
    else if (/^-[^-]/.test(text)) {
      for (let j = 1; j < text.length; j += 1) {
        // The rest of the cluster, or else the next argument, is the value.
        if (shortValues.includes(text[j])) {
          if (j === text.length - 1) i += 1;
          break;
        }
        if (text[j] === 'S' || text[j] === 'u') break;
      }
    }
  }
  return options;
}

/** Whether a cluster such as -am holds the flag, not counting attached values. */
function hasShortFlag(text, flag, valueLetters) {
  if (!/^-[^-]/.test(text)) return false;
  for (const c of text.slice(1)) {
    if (c === flag) return true;
    if (valueLetters.includes(c) || c === 'S' || c === 'u') return false;
  }
  return false;
}

async function analyseGit(args, state, depth) {
  let dir = state.cwd;
  let gitDir = null;
  let i = 0;
  for (; i < args.length; i += 1) {
    const { text, dynamic } = args[i];
    if (text === '-c' || text === '--config-env' || text.startsWith('--config-env=')) {
      const value = text.startsWith('--config-env=') ? { text: text.slice(13) } : args[++i];
      if (!value) return;
      const key = value.text.split('=')[0].toLowerCase();
      if (key === 'core.hookspath') refuse('changing core.hooksPath is not allowed');
      if (/^(?:alias\.|include)/.test(key) || key.startsWith('$')) refuse('this -c setting can hide a skipped hook');
    } else if (text === '-C') {
      const value = args[++i];
      dir = dir === null || !value || value.dynamic ? null : state.resolve(dir, expandHome(value.text));
    } else if (text === '--git-dir' || text.startsWith('--git-dir=')) {
      const value = text === '--git-dir' ? args[++i] : { text: text.slice(10), dynamic };
      gitDir = !value || value.dynamic ? undefined : expandHome(value.text);
    } else if (text === '--work-tree' || text === '--namespace' || text === '--super-prefix') i += 1;
    else if (!text.startsWith('-')) break;
  }
  const sub = args[i];
  if (!sub) return;
  if (sub.dynamic) refuse('a git subcommand built from a variable cannot be checked');
  const rest = args.slice(i + 1);
  const where = () => {
    if (dir === null || gitDir === undefined) refuse('cannot tell which repository this is for; run it from the checkout');
    return gitDir === null ? ['-C', dir] : ['-C', dir, `--git-dir=${gitDir}`];
  };
  const verb = sub.text;

  if (verb === 'commit-tree') refuse('commit-tree makes commits that no hook sees');
  if (verb === 'send-pack' || verb === 'http-push') refuse(`${verb} pushes without the pre-push hook`);
  if (verb === 'config') return analyseConfig(rest);
  if (verb === 'lfs' && rest[0]?.text === 'push') refuse('git lfs push sends files around the hooks');

  const messageLetters = verb === 'commit' ? 'mFCct' : verb === 'push' ? 'o' : 'm';
  const values = verb === 'push' ? PUSH_VALUES : COMMIT_VALUES;
  const options = optionWords(rest, values, messageLetters);
  if (options.some((w) => isNoVerify(w.text))) refuse('skipping git hooks (--no-verify) is not allowed');
  if (verb === 'commit' && options.some((w) => hasShortFlag(w.text, 'n', 'mFCct'))) {
    refuse('git commit -n skips the hooks');
  }
  if (verb === 'am' && options.some((w) => hasShortFlag(w.text, 'n', 'Cp'))) refuse('git am -n skips the hooks');

  if (verb === 'commit' || verb === 'push' || (verb === 'subtree' && rest.some((w) => w.text === 'push'))) {
    if (options.some((w) => w.expandsFirst)) {
      refuse('an unquoted variable or substitution here could skip the hooks; quote it or write it out');
    }
    if (state.changed.size) refuse(`${[...state.changed][0]} is changed in the same command as a ${verb}`);
    const problem = state.hooksProblem(where());
    if (problem) refuse(`the privacy hooks are not installed here (${problem}); run npm run setup`);
    state.sawCommit = true;
    return;
  }

  // Commands that run other commands.
  if (verb === 'rebase' || verb === 'submodule' || verb === 'bisect') {
    for (let j = 0; j < rest.length; j += 1) {
      const { text } = rest[j];
      if (text === '-x' || text === '--exec') await analyse(rest[++j]?.text ?? '', state, depth + 1);
      else if (text.startsWith('--exec=')) await analyse(text.slice(7), state, depth + 1);
      else if (text === 'foreach' || text === 'run') {
        const script = rest.slice(j + 1).filter((w, n) => n > 0 || !w.text.startsWith('-'));
        await analyse(script.map((w) => w.text).join(' '), state, depth + 1);
        break;
      }
    }
    return;
  }
  if (BUILTINS.has(verb)) return;
  const alias = state.gitAlias(dir ?? state.start, verb);
  if (!alias) return;
  const tail = rest.map((w) => `'${w.text.replaceAll("'", "'\\''")}'`).join(' ');
  if (alias.startsWith('!')) return analyse(`${alias.slice(1)} ${tail}`, state, depth + 1);
  return analyse(`git -C '${(dir ?? state.start).replaceAll("'", "'\\''")}' ${alias} ${tail}`, state, depth + 1);
}

function analyseConfig(rest) {
  const words = rest.map((w) => w.text);
  const lower = words.map((w) => w.toLowerCase());
  const reading =
    words.some((w) => /^(?:--get(?:-all|-regexp|-urlmatch)?|--list|-l)$/.test(w)) || words[0] === 'get' || words[0] === 'list';
  if (reading) return;
  if (words.some((w) => w === '-e' || w === '--edit') || words[0] === 'edit') refuse('editing git settings by hand is not allowed');
  const removing = words.some((w) => /^(?:--unset(?:-all)?|--remove-section|--rename-section|--add|--replace-all)$/.test(w)) ||
    /^(?:set|unset|remove-section|rename-section)$/.test(words[0] ?? '');
  const plain = words.filter((w, i) => !w.startsWith('-') && !['-f', '--file', '--blob', '--type', '--default'].includes(words[i - 1]));
  // "git config key" only reads; a second argument or a removing option writes.
  const writing = removing || plain.length > 1;
  if (!writing) return;
  if (lower.some((w) => w === 'core.hookspath' || w === 'core')) refuse('changing core.hooksPath is not allowed');
  if (lower.some((w) => w.startsWith('include'))) refuse('including other git settings is not allowed');
  if (lower.some((w) => w.startsWith('alias')) && words.some((w) => /no-verify|hookspath|commit|push|!/i.test(w))) {
    refuse('this git alias could hide a skipped hook');
  }
}

// ---------------------------------------------------------------- curl and wget

const GITHUB_API = /(?:^|[/@.=])(?:api|uploads)\.github\.com(?![\w.\-])/i;
const READ_METHODS = /^(?:GET|HEAD|OPTIONS)$/i;

/** Text written to GitHub this way would be public without ever being scanned. */
function analyseDownload(name, args) {
  if (!args.some((w) => GITHUB_API.test(w.text))) return;
  let method = null;
  let body = false;
  let asQuery = false;
  for (let i = 0; i < args.length; i += 1) {
    const { text } = args[i];
    let m;
    if (name === 'curl') {
      // -sXPOST and -sd are clusters; --data-binary and the like are long.
      if ((m = /^(?:-[a-zA-Z]*X|--request(?:=|$))(.*)$/.exec(text))) method = m[1] ? { text: m[1] } : args[++i];
      else if (/^-[sSfLkvign]*[dFTK]/.test(text) || /^--(?:data|form|upload-file|json|config)/.test(text)) body = true;
      else if (/^-[sSfLkv]*G/.test(text) || text === '--get') asQuery = true;
    } else {
      if ((m = /^--method(?:=(.*))?$/.exec(text))) method = m[1] ? { text: m[1] } : args[++i];
      else if (/^--(?:post-data|post-file|body-data|body-file|config)/.test(text)) body = true;
    }
  }
  const writing = method ? method.dynamic || !READ_METHODS.test(method.text) : body && !asQuery;
  if (writing) refuse(`writing to GitHub with ${name} is refused; use gh, whose text can be checked`);
}

// ---------------------------------------------------------------- gh

const GH_READ = {
  pr: ['view', 'list', 'diff', 'checks', 'status', 'checkout', 'ready', 'lock', 'unlock'],
  issue: ['view', 'list', 'status', 'lock', 'unlock', 'pin', 'unpin'],
  repo: ['view', 'list', 'clone', 'set-default'],
  release: ['view', 'list', 'download', 'verify', 'verify-asset'],
  gist: ['view', 'list', 'clone'],
  secret: ['list', 'set', 'delete', 'remove'],
  variable: ['list', 'get', 'delete'],
  label: ['list'],
  workflow: ['list', 'view', 'enable', 'disable'],
  config: ['get', 'list'],
};
const GH_READ_GROUPS = new Set(['run', 'search', 'status', 'auth', 'cache', 'ruleset', 'help', 'version', 'browse', 'completion', 'attestation']);

async function analyseGh(args, command, state) {
  const words = args.map((w) => w.text);
  if (words.includes('--help') || words[0] === '--version') return;
  const positions = [];
  for (let i = 0; i < words.length && positions.length < 2; i += 1) {
    if (words[i] === '-R' || words[i] === '--repo' || words[i] === '--hostname') i += 1;
    else if (!words[i].startsWith('-')) positions.push(i);
  }
  const [group, action] = positions.map((i) => words[i]);
  if (group === undefined) return;
  if (args[positions[0]].dynamic) refuse('this gh command cannot be checked');

  if (group === 'api') return analyseApi(args.filter((_, i) => i !== positions[0]));
  if (group === 'pr' && action === 'merge') refuse('gh pr merge creates a commit that no hook sees');
  if (group === 'pr' && action === 'update-branch') refuse('gh pr update-branch creates a commit that no hook sees');
  if (group === 'repo' && action === 'sync') refuse('gh repo sync changes a branch without the hooks');
  if (group === 'alias' && action !== 'list') refuse('gh aliases can hide a refused command');
  if (group === 'alias') return;
  if (GH_READ_GROUPS.has(group) || GH_READ[group]?.includes(action)) return;

  // Everything else may publish text: all of it must be visible here.
  if (args.some((w) => w.dynamic)) {
    refuse('gh text from variables, substitutions or globs cannot be checked; write it out or use --body-file');
  }
  if (words.some((w) => w === '--editor' || w === '-e' || w === '--recover' || w === '--template' || w.startsWith('--template='))) {
    refuse('gh text written in an editor or taken from a template cannot be checked');
  }
  if (state.cwd === null) refuse('cannot tell which folder gh runs in');

  const files = [];
  const creating = (group === 'pr' || group === 'issue') && action === 'create';
  let hasText = false;
  for (let i = positions[1] === undefined ? words.length : positions[1] + 1; i < words.length; i += 1) {
    const w = words[i];
    // "-dF notes.md" would hide which file is sent.
    if (['pr', 'issue', 'release'].includes(group) && /^-[A-Za-z]+F/.test(w)) {
      refuse('write -F as an option of its own, and values apart from their flag');
    }
    const long = /^(--body-file|--notes-file)(?:=(.*))?$/.exec(w);
    const short = /^-F(.*)$/.exec(w);
    if (long || (short && ['pr', 'issue', 'release'].includes(group))) {
      const attached = long ? long[2] : short[1].replace(/^=/, '') || undefined;
      const value = attached ?? words[++i];
      if (value === undefined || value === '-') refuse('gh text from standard input cannot be checked; use a file');
      files.push(value);
      hasText = true;
    } else if (/^(?:--title|--body|--notes|--fill|--fill-first|--fill-verbose|--web|--generate-notes|-t|-b|-f|-w|-n)/.test(w)) {
      hasText = true;
    } else if (group === 'gist' && (w === '-a' || w === '--add')) files.push(words[++i] ?? '-');
  }
  if (creating && !hasText) refuse('without --title and --body the text is typed later and cannot be checked');

  // Files given as arguments are uploaded as they are.
  const uploads = [];
  if (group === 'release' && (action === 'create' || action === 'upload')) {
    uploads.push(...plainArguments(words.slice(positions[1] + 1), ['-t', '--title', '-n', '--notes', '-F', '--notes-file', '--target', '--discussion-category', '-R', '--repo', '--notes-start-tag']).slice(1).map((f) => f.split('#')[0]));
  }
  if (group === 'gist' && (action === 'create' || action === 'edit')) {
    const list = plainArguments(words.slice(positions[1] + 1), ['-d', '--desc', '-f', '--filename', '-a', '--add', '-r', '--remove']);
    if (action === 'edit') list.shift();
    if (action === 'create' && (!list.length || words.includes('-'))) {
      refuse('a gist from standard input cannot be checked; use a file');
    }
    uploads.push(...list);
  }
  await scanPublished(words, files, uploads, state);
}

function plainArguments(words, valueOptions) {
  const out = [];
  for (let i = 0; i < words.length; i += 1) {
    if (valueOptions.includes(words[i])) i += 1;
    else if (!words[i].startsWith('-')) out.push(words[i]);
  }
  return out;
}

/** Runs the scanner over the arguments and over the files that gh will send. */
async function scanPublished(words, textFiles, uploads, state) {
  const { readFileSync, statSync } = await import('node:fs');
  const { scanFile, scanText, decodeText } = await import('./rules.mjs');
  const { loadTerms, PrivacyError } = await import('./terms.mjs');
  let terms;
  try {
    terms = loadTerms({ forbidden: [state.root] });
  } catch (error) {
    refuse(error instanceof PrivacyError ? error.message : 'the word list cannot be read');
  }
  const findings = [];
  words.forEach((word, i) => {
    // The value may be attached to its flag: "--title=x" or "-tx".
    const values = [word.replace(/^--?[A-Za-z][\w\-]*=/, '')];
    if (/^-[A-Za-z]./.test(word)) values.push(word.slice(2));
    for (const value of values) {
      for (const f of scanText(value, { terms }).findings) findings.push(`argument ${i + 1}: ${f.rule}`);
    }
  });
  const read = (file) => {
    const full = state.resolve(state.cwd, expandHome(file));
    try {
      if (!statSync(full).isFile()) throw new Error();
      return readFileSync(full);
    } catch {
      return refuse('a file for gh does not exist yet or cannot be read, so it cannot be checked');
    }
  };
  textFiles.forEach((file, i) => {
    const text = decodeText(read(file));
    if (text === null) refuse('a text file for gh is not readable text');
    for (const f of scanText(text, { terms }).findings) findings.push(`text file ${i + 1} line ${f.line}: ${f.rule}`);
  });
  uploads.forEach((file, i) => {
    const content = read(file);
    const name = file.split('/').at(-1);
    for (const f of scanFile({ path: name, content }, { terms, binaryTypes: ['png', 'jpg', 'jpeg'] }).findings) {
      findings.push(`upload ${i + 1}${f.line ? ` line ${f.line}` : ''}: ${f.rule}`);
    }
  });
  if (findings.length) refuse(`the privacy check found: ${[...new Set(findings)].slice(0, 20).join('; ')}`);
}

function analyseApi(args) {
  let method = null;
  let endpoint = null;
  let endpointDynamic = false;
  const fields = [];
  let input = false;
  for (let i = 0; i < args.length; i += 1) {
    const { text, dynamic } = args[i];
    let m;
    if ((m = /^(?:-X|--method)(?:=?(.+))?$/.exec(text))) {
      const value = m[1] ? { text: m[1], dynamic } : args[++i];
      if (!value || value.dynamic) refuse('the method of this gh api call cannot be checked');
      method = value.text.toUpperCase();
    } else if ((m = /^(?:-f|-F|--field|--raw-field)(?:=?(.+))?$/.exec(text))) {
      fields.push(m[1] ? { text: m[1], dynamic } : (args[++i] ?? { text: '', dynamic: true }));
    } else if (/^--input(?:=|$)/.test(text)) {
      input = true;
      if (text === '--input') i += 1;
    } else if (/^(?:-H|--header|--jq|-q|--template|-t|--hostname|--cache|-p|--preview)$/.test(text)) i += 1;
    else if (!text.startsWith('-')) {
      endpoint ??= text;
      endpointDynamic ||= dynamic;
    } else if (dynamic || /^-[a-zA-Z]{2,}/.test(text)) refuse('this gh api call cannot be checked; write the options separately');
  }

  if (endpoint?.replace(/^\//, '') === 'graphql') {
    const query = fields.find((f) => f.text.startsWith('query='));
    const body = query?.text.slice(6).replace(/#[^\n]*/g, '').trim() ?? '';
    const readOnly =
      !input && query && !query.dynamic && /^(?:query\b|\{)/.test(body) && !/\bmutation\b/.test(body) && !body.startsWith('@');
    if (!readOnly) refuse('only literal GraphQL queries are allowed; writing gh api calls are refused');
    return;
  }
  const effective = method ?? (fields.length || input ? 'POST' : 'GET');
  if (effective !== 'GET' && effective !== 'HEAD') refuse('writing gh api calls are refused');
  if (endpointDynamic && method === null && fields.length) refuse('writing gh api calls are refused');
}

// ---------------------------------------------------------------- main

async function main() {
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const tool = input.tool_input ?? {};
  if (typeof tool.command !== 'string') {
    if (input.tool_name === 'Monitor' && tool.ws) return;
    refuse('there is no command to check');
  }
  const { hooksProblem, gitLine } = await import('./hooks.mjs');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const start = path.resolve(tool.cwd ?? input.cwd ?? root);
  const state = {
    root,
    start,
    // A reused terminal tab can be anywhere.
    cwd: input.tool_name === 'mcp__terminal__run_in_terminal' && tool.tab_id ? null : start,
    home: process.env.HOME ?? '/',
    changed: new Set(),
    sawCommit: false,
    resolve: (from, to) => path.resolve(from, to),
    hooksProblem,
    gitAlias: (dir, name) => gitLine(['-C', dir, 'config', '--get', `alias.${name}`]),
  };
  await analyse(tool.command, state);
  // HOME=x on its own line, then a commit.
  if (state.sawCommit && state.changed.size) refuse(`${[...state.changed][0]} is changed in a command that commits or pushes`);
}

try {
  await main();
  process.exitCode = 0;
} catch (error) {
  console.error(
    error instanceof Refused
      ? `privacy rule: refused: ${error.message}`
      : `privacy rule: the check itself failed (${error?.code ?? error?.name}), so the command is refused`,
  );
  process.exitCode = 2;
}
