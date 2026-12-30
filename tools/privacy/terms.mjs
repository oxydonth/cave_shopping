// The private word list: where it lives, how it is read and how it is matched.
// Nothing here ever puts a word, or the text it was found in, into a message.
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** An error whose message is safe to print: it never holds any content. */
export class PrivacyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PrivacyError';
  }
}

export const splitLines = (text) => text.split(/\r\n|\r|\n|\u2028|\u2029/);

// ---------------------------------------------------------------- normalising

// Umlauts stay apart from their base letter until matching, so that an entry can
// accept ä, ae and a without also reading every "ae" as "a".
const MARKS = { a: '\uE000', o: '\uE001', u: '\uE002' };
const VOWEL_OF_MARK = { '\uE000': 'a', '\uE001': 'o', '\uE002': 'u' };
const UMLAUTS = new Map([['ä', MARKS.a], ['ö', MARKS.o], ['ü', MARKS.u]]);
const SPECIAL = new Map([
  ['ß', 'ss'], ['ẞ', 'ss'], ['ø', 'o'], ['ł', 'l'], ['đ', 'd'], ['æ', 'ae'], ['œ', 'oe'], ['ı', 'i'],
  ['ي', 'ی'], ['ى', 'ی'], ['ك', 'ک'],
]);

const IGNORABLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}]/u;
const COMBINING = /\p{M}/u;
const folded = new Map();

/** null for an invisible character, '' for one that is dropped, else its plain form. */
function fold(cp) {
  let out = folded.get(cp);
  if (out !== undefined) return out;
  const code = cp.codePointAt(0);
  if (IGNORABLE.test(cp)) out = null;
  else if (COMBINING.test(cp) || code === 0x0640) out = '';
  else if (/\s/u.test(cp)) out = ' ';
  else if (/\p{Pd}/u.test(cp) || code === 0x2212) out = '-';
  else if (code >= 0x0660 && code <= 0x0669) out = String(code - 0x0660);
  else if (code >= 0x06f0 && code <= 0x06f9) out = String(code - 0x06f0);
  else {
    const lower = cp.toLowerCase();
    out = UMLAUTS.get(lower) ?? SPECIAL.get(lower);
    if (out === undefined) {
      out = '';
      for (const c of lower.normalize('NFD')) {
        if (!COMBINING.test(c)) out += SPECIAL.get(c) ?? c;
      }
    }
  }
  folded.set(cp, out);
  return out;
}

const isLetter = (c) => /[\p{L}\uE000-\uE002]/u.test(c);
const isDigit = (c) => /\p{Nd}/u.test(c);
const isLatin = (c) => /[\p{Script=Latin}\uE000-\uE002]/u.test(c);

/**
 * Plain form of a text, with the places where a token may start or end.
 * Invisible characters are removed, or with `ignorableAsSpace` count as a space.
 */
export function normalise(text, { ignorableAsSpace = false } = {}) {
  const units = [];
  const push = (value, upper, lower) => {
    if (value === ' ' && units.length && units[units.length - 1].value === ' ') return;
    units.push({ value, upper, lower });
  };
  splitLines(text).forEach((line, index) => {
    if (index > 0) push('\n', false, false);
    for (const cp of line.normalize('NFKC')) {
      let value = fold(cp);
      if (value === null) {
        if (!ignorableAsSpace) continue;
        value = ' ';
      }
      if (value === '') continue;
      push(value, /[\p{Lu}\p{Lt}]/u.test(cp), /\p{Ll}/u.test(cp));
    }
  });

  const s = units.map((u) => u.value).join('');
  const boundary = new Uint8Array(s.length + 1);
  const newlines = [];
  let offset = 0;
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i];
    if (unit.value === '\n') newlines.push(offset);
    if (i === 0) boundary[0] = 1;
    else {
      const before = units[i - 1];
      const p = Array.from(before.value).at(-1);
      const c = Array.from(unit.value)[0];
      const letters = isLetter(p) && isLetter(c);
      const digits = isDigit(p) && isDigit(c);
      let edge = !letters && !digits;
      if (letters) {
        const camel = before.lower && unit.upper;
        const acronymEnd = before.upper && unit.upper && Boolean(units[i + 1]?.lower);
        edge = camel || acronymEnd || isLatin(p) !== isLatin(c);
      }
      if (edge) boundary[offset] = 1;
    }
    offset += unit.value.length;
  }
  boundary[s.length] = 1;

  /** 1-based line of an offset into `s`. */
  const lineOf = (at) => {
    let lo = 0;
    let hi = newlines.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (newlines[mid] < at) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  };
  return { s, boundary, lineOf };
}

// ---------------------------------------------------------------- phrases

const escapeRe = (c) => c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const SEPARATORS = '[\\s\\-_.+]';
// Between the words of an entry. Across a line break also the marks that start a
// comment line or a list item.
const GAP = '[ \\-_.+]*(?:\\n[ \\n\\-_.+/*#>|;%•<!]*(?:[0-9]{1,3}[.)] *)?)?';
// The endings of a street, which are written in three ways.
const STREET_END = /(?:strasse|str)$/;
const STREET = '(?:strasse|str(?![\\p{L}\\uE000-\\uE002]))';

function partPattern(part) {
  const chars = Array.from(part);
  let out = '';
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    const mark = MARKS[c];
    if (mark && chars[i + 1] === 'e') {
      out += `(?:${mark}|[${c}${mark}]e)`;
      i += 1;
    } else if (mark) out += `[${c}${mark}]`;
    else if (VOWEL_OF_MARK[c]) out += `(?:${c}|${VOWEL_OF_MARK[c]}e?)`;
    else out += escapeRe(c);
  }
  return out;
}

/** null when the phrase holds no letter or digit and so would match anything or nothing. */
export function compilePhrase(phrase, { street = false } = {}) {
  const { s } = normalise(phrase, { ignorableAsSpace: true });
  const parts = s.split(new RegExp(`${SEPARATORS}+`, 'u')).filter(Boolean);
  if (!parts.some((p) => /[\p{L}\p{N}\uE000-\uE002]/u.test(p))) return null;
  const patterns = parts.map(partPattern);
  const last = parts.at(-1);
  const stem = last.replace(STREET_END, '');
  if (street && stem !== last && (stem || parts.length > 1)) {
    patterns[patterns.length - 1] = stem ? `${partPattern(stem)}${GAP}${STREET}` : STREET;
  }
  return {
    pattern: patterns.join(GAP),
    length: Array.from(parts.join(' ')).length,
  };
}

function spans(pattern, norm, insideWords) {
  const re = new RegExp(pattern, 'gu');
  const found = [];
  let m;
  while ((m = re.exec(norm.s))) {
    const start = m.index;
    const end = start + m[0].length;
    if (insideWords || (norm.boundary[start] && norm.boundary[end])) found.push([start, end]);
    re.lastIndex = start + (norm.s.codePointAt(start) > 0xffff ? 2 : 1);
  }
  return found;
}

// ---------------------------------------------------------------- numbers

/** Whether the number at [start, end) is an energy value in kilojoules. */
export function isKilojoule(s, start, end) {
  const after = s.slice(end, end + 16);
  if (/^ ?-?\(?(?:kj|kilojoule|کیلو ?ژول)/i.test(after)) return true;
  if (/^ ?-?(?:kcal|cal|kalor|calor|کیلو ?کالری|کالری)/i.test(after)) return false;
  const before = s.slice(Math.max(0, start - 20), start);
  // After an amount ("<number> kJ (") comes the same energy in the other unit.
  return /(?<![0-9] ?)(?:kj|kilojoules?|کیلو ?ژول)[)"'\]]* ?[:=(]? ?["']?$/i.test(before);
}

// A listed target counts wherever it is written. Only a number that is plainly
// something else passes: another unit, a date, a version, a port, a length of
// time or a size by its name, or a part of an identifier. Written with its unit
// of energy it never passes.
const ENERGY_AFTER = /^(?:[.,]0{1,2})?[ \-]?\(?(?:k?cal(?:s|ories?)?(?![\p{L}])|kilokalorien|kalorien|کیلو ?کالری|کالری)/u;
const ENERGY_BEFORE = /(?:(?<![\p{L}])k?cals?|calories|kalorien|کالری)["')\]]* ?[:=(|]? ?["']?$/u;
const UNITS = [
  'mg|μg|mcg|kg|gr|gramm|grams?|ml|cl|dl|liters?|litres?',
  'ms|sec|secs|seconds?|min|mins|minutes?|hrs?|hours?',
  'bytes?|kb|mb|gb|tb|kib|mib|gib',
  '€|eur|euros?|\\$|usd|£|gbp|chf|ct|cents?|%|percent|prozent',
  'mm|cm|km|px|pt|rem|em|dp|dpi|hz|khz|mhz|ghz|rpm|mah|wh|kwh|kw|°[cf]?',
  'chars?|characters?|zeichen|tokens?|lines?|zeilen|rows?|words?|items?|entries|files?',
  'offers?|angebote?|users?|stars?|requests?|times|mal',
  'گرم|کیلو ?گرم|تومان|ریال|میلی|ثانیه',
].join('|');
// One letter is a unit only if it does not name the next field: "<n> S: x",
// "<n> B=x". Grams and litres are written before a colon in prose, so for those
// only "=" or a colon with a number counts.
const ANY_UNIT = [
  `(?:${UNITS})(?![\\p{L}\\p{N}_])`,
  `[bsh](?![\\p{L}\\p{N}_])(?! ?[:=])`,
  `[gl](?![\\p{L}\\p{N}_])(?! ?=| ?: ?["']?[0-9])`,
].join('|');
const UNIT_AFTER = new RegExp(`^[ \\-]?(?:${ANY_UNIT})`, 'u');
const DECIMAL_WITH_UNIT = new RegExp(`^,[0-9]{1,2} ?(?:${ANY_UNIT})`, 'u');
// A comma on either side makes it a row of values, not a decimal.
const ROW_AFTER = /^,[0-9]+[^,\n]{0,8},[ ]?[0-9]/;
const CURRENCY_BEFORE = /(?:€|\$|£|(?<![a-z])(?:eur|usd|gbp|chf)) ?$/;
const MONTHS = (
  'january february march april may june july august september october november december ' +
  'jan feb mar apr jun jul aug sep sept oct nov dec januar februar märz mai juni juli oktober dezember'
)
  .split(' ')
  .map((month) => normalise(month).s)
  .join('|');
const DATE_BEFORE = [
  /(?<![0-9])[0-3]?[0-9][./\-][0-3]?[0-9][./\-]$/u,
  /(?<![0-9])(?:0?[1-9]|1[0-2])\/$/u,
  new RegExp(`(?<![\\p{L}])(?:${MONTHS})\\.? (?:[0-3]?[0-9](?:st|nd|rd|th|\\.)?,? )?$`, 'u'),
  /(?:©|\(c\)|copyright|(?<![\p{L}])(?:year|jahr))["']? ?[:=]? ?["']?(?:[0-9]{4} ?- ?)?$/u,
];
const DATE_AFTER = /^(?:-(?:0[1-9]|1[0-2])(?![0-9])|\/(?:0[1-9]|1[0-2])\/[0-3][0-9])/;
const VERSION_BEFORE = /(?:@|\^|(?<![a-z0-9])v)$/;
// A port follows a real host, or the word.
const HOST = [
  'localhost',
  '(?:[0-9]{1,3}\\.){3}[0-9]{1,3}',
  '\\[[0-9a-f]*:[0-9a-f:.]*\\]',
  '(?:[a-z0-9\\-]+\\.)+(?:com|net|org|io|dev|app|de|eu|co|ai|local|internal|test|example|invalid|lan|arpa)',
].join('|');
const PORT_BEFORE = new RegExp(
  `(?:(?<![a-z0-9.\\-])(?:${HOST}):|://[^\\s/"']*:|(?<![a-z])port["']?(?: ?[:=])? ?["']?)$`,
);
// "timeoutMs: 2000" or width="1500": the name before says what the number is.
const NAMED_BEFORE =
  /(?<![a-z])[a-z_]*(?:timeout|delay|interval|duration|_ms|width|height|max_?length|bytes)(?:_?ms)?["']? ?[:=(] ?["'{]?$/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** Whether the digits are a piece of a hash, a UUID or an encoded value. */
function inIdentifier(s, start, end) {
  let from = start;
  let to = end;
  while (from > 0 && start - from < 200 && /[a-z0-9]/.test(s[from - 1])) from -= 1;
  while (to < s.length && to - end < 200 && /[a-z0-9]/.test(s[to])) to += 1;
  const token = s.slice(from, to);
  if (/^[0-9a-f]+$/.test(token) && /[a-f]/.test(token) && (token.length >= 7 || (s[from - 1] === '#' && token.length === 6))) {
    return true;
  }
  if (token.length >= 20 && /[a-z]/.test(token) && token.match(/[0-9]+/g).length >= 3) return true;
  const around = Math.max(0, start - 36);
  return [...s.slice(around, end + 36).matchAll(UUID)].some(
    (m) => around + m.index <= start && end <= around + m.index + m[0].length,
  );
}

/** Whether the digits at [start, end) are plainly not an amount of energy. */
function isSomethingElse(s, start, end, value) {
  const before = s.slice(Math.max(0, start - 48), start);
  const after = s.slice(end, end + 24);
  // With a fraction it is another number; with ".0" it is the same one.
  if (/^[.\u066B][0-9]/.test(after) && !/^[.\u066B]0{1,2}(?![0-9])/.test(after)) return true;
  // A part of a longer number, written with the same separator between threes.
  if (/^['_\u066C][0-9]{3}(?![0-9])/.test(after)) return true;
  const separator = /[^0-9]/.exec(s.slice(start, end))?.[0];
  if (separator && after[0] === separator && /^.[0-9]{3}(?![0-9])/.test(after)) return true;
  if (ENERGY_AFTER.test(after)) return false;
  // "kcal <n> min" is a minimum, not minutes.
  if (ENERGY_BEFORE.test(before) && /^ ?min(?![\p{L}])/u.test(after)) return false;
  if (UNIT_AFTER.test(after) || CURRENCY_BEFORE.test(before)) return true;
  if (DECIMAL_WITH_UNIT.test(after) && !/, ?$/.test(before) && !ROW_AFTER.test(after)) return true;
  if (isKilojoule(s, start, end)) return true;
  const year = [19, 20].includes(Math.floor(value / 100));
  if (year && (DATE_AFTER.test(after) || DATE_BEFORE.some((re) => re.test(before)))) return true;
  // The XML namespaces every SVG file names.
  if (/w3\.org\/$/.test(before)) return true;
  if (/^(?:\.[0-9]+\.[0-9]|\.x(?![a-z]))/.test(after) || VERSION_BEFORE.test(before)) return true;
  if (PORT_BEFORE.test(before) || NAMED_BEFORE.test(before)) return true;
  // 1920x1080
  if (/^ ?[x×] ?[0-9]{2}/.test(after) || /[0-9]{2} ?[x×] ?$/.test(before)) return true;
  return inIdentifier(s, start, end);
}

function targetPattern(target) {
  const digits = String(target);
  let body = digits;
  if (digits.length > 3) {
    const head = digits.length % 3 || 3;
    const groups = [digits.slice(0, head)];
    for (let i = head; i < digits.length; i += 3) groups.push(digits.slice(i, i + 3));
    body = groups.join("[ .,'_\\u066C\\u060C]?");
  }
  // A comma before the number separates the columns of a row.
  return `(?<![0-9])(?<![0-9][.\\u066B])${body}(?![0-9])`;
}

/** Where listed targets are written, as [start, end) in the plain text. */
function targetSpans(targets, norm) {
  const found = [];
  for (const target of targets) {
    const re = new RegExp(targetPattern(target), 'gu');
    let m;
    while ((m = re.exec(norm.s))) {
      const start = m.index;
      const end = start + m[0].length;
      if (!isSomethingElse(norm.s, start, end, target)) found.push([start, end]);
    }
  }
  return found;
}

// ---------------------------------------------------------------- the list

/** Reads the text of a word list. Throws, naming only a line number, on anything unknown. */
export function parseTerms(text) {
  const words = [];
  const excepts = [];
  const targets = [];
  splitLines(text.replace(/^\uFEFF/, '')).forEach((raw, index) => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    const number = index + 1;
    const match = /^(word|place|target|except)\s*:(.*)$/i.exec(line);
    if (!match) throw new PrivacyError(`word list line ${number}: unknown entry`);
    const kind = match[1].toLowerCase();
    const value = match[2].trim();
    if (kind === 'target') {
      const plain = normalise(value).s;
      if (!/^[0-9][0-9.,' \u066C\u060C]*$/.test(plain)) {
        throw new PrivacyError(`word list line ${number}: target is not a number`);
      }
      const n = Number(plain.replace(/[^0-9]/g, ''));
      if (!Number.isSafeInteger(n) || n <= 0) {
        throw new PrivacyError(`word list line ${number}: target is not a number`);
      }
      targets.push(n);
      return;
    }
    const compiled = compilePhrase(value, { street: kind === 'place' });
    if (!compiled) throw new PrivacyError(`word list line ${number}: empty entry`);
    if (kind === 'except') excepts.push(compiled);
    else words.push({ rule: `private-${kind}`, ...compiled });
  });
  if (!words.length && !targets.length) throw new PrivacyError('word list has no entries');
  return { words, excepts, targets };
}

const ENTITIES = { auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', nbsp: ' ' };
const ESCAPED = /\\u([0-9a-fA-F]{4})|&#x([0-9a-fA-F]{1,6});|&#([0-9]{1,7});|&([AaOoUu]uml|szlig|nbsp);|(?:%[0-9a-fA-F]{2})+/g;

/** The text with JSON, HTML and address escapes written out. Line breaks stay put. */
function unescaped(text) {
  return text.replace(ESCAPED, (all, json, hex, decimal, name) => {
    let out = all;
    if (name) out = ENTITIES[name] ?? all;
    else if (json ?? hex ?? decimal) {
      const code = parseInt(json ?? hex ?? decimal, decimal ? 10 : 16);
      if (code <= 0x10ffff) out = String.fromCodePoint(code);
    } else {
      try {
        out = decodeURIComponent(all);
      } catch {
        // Not UTF-8: leave it as written.
      }
    }
    return out.replace(/[\r\n\u2028\u2029]/g, ' ');
  });
}

/** Findings of the private list in a text, as { rule, line }. */
export function matchTerms(terms, text) {
  const readings = new Set([text, unescaped(text)]);
  const variants = [];
  for (const reading of readings) {
    variants.push(normalise(reading));
    // Invisible characters can join two words or hide inside one: try both.
    if (IGNORABLE.test(reading)) variants.push(normalise(reading, { ignorableAsSpace: true }));
  }
  const found = new Map();
  const add = (rule, line) => found.set(`${rule}:${line}`, { rule, line });

  for (const norm of variants) {
    const excepted = terms.excepts.flatMap((e) => spans(e.pattern, norm, false));
    // An exception must be longer than what it excuses.
    const covered = (start, end) => excepted.some(([a, b]) => a <= start && end <= b && b - a > end - start);
    for (const word of terms.words) {
      for (const [start, end] of spans(word.pattern, norm, word.length >= 6)) {
        if (!covered(start, end)) add(word.rule, norm.lineOf(start));
      }
    }
    for (const [start, end] of targetSpans(terms.targets, norm)) {
      if (!covered(start, end)) add('private-target', norm.lineOf(start));
    }
  }
  return [...found.values()].sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
}

export function termsPath(env = process.env) {
  if (env.CAVE_PRIVACY_TERMS_FILE) return path.resolve(env.CAVE_PRIVACY_TERMS_FILE);
  const xdg = env.XDG_CONFIG_HOME;
  const base = xdg && path.isAbsolute(xdg) ? xdg : path.join(env.HOME || homedir(), '.config');
  return path.join(base, 'cave_shopping', 'private-terms.txt');
}

/** The real path, also for a file that does not exist yet. */
function realish(file) {
  const tail = [];
  let head = path.resolve(file);
  for (;;) {
    try {
      return path.join(realpathSync(head), ...tail);
    } catch {
      const parent = path.dirname(head);
      if (parent === head) return path.resolve(file);
      tail.unshift(path.basename(head));
      head = parent;
    }
  }
}

export function assertOutside(file, forbidden) {
  for (const dir of forbidden) {
    for (const [f, d] of [[realish(file), realish(dir)], [path.resolve(file), path.resolve(dir)]]) {
      const relative = path.relative(d, f);
      const outside = relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
      if (!outside) throw new PrivacyError('word list is inside the repository');
    }
  }
}

export function loadTerms({ env = process.env, forbidden = [] } = {}) {
  const file = termsPath(env);
  assertOutside(file, forbidden);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file));
  } catch {
    throw new PrivacyError('word list is missing or unreadable (npm run setup)');
  }
  return parseTerms(text);
}
