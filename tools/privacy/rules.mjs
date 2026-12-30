// General privacy rules. Pure functions: text or bytes in, rule names and line
// numbers out. A matched value never leaves this file.
import { PrivacyError, isKilojoule, matchTerms, splitLines } from './terms.mjs';

export const MAX_BYTES = 2_000_000;
/** Larger text is not read at all, and that cannot be excepted. */
export const MAX_SCAN_BYTES = 20_000_000;

/** No privacy-allow marker and no config exception can switch these off. */
export const NEVER_ALLOWED = new Set(['secret', 'private-word', 'private-place', 'private-target', 'unreadable']);

// ---------------------------------------------------------------- helpers

/** The text as the rules read it: same lines, plain characters and digits. */
function plain(text) {
  return splitLines(text)
    .map((line) =>
      line
        .normalize('NFKC')
        .replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, '')
        .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
        .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
        .replace(/[\u2010-\u2015\u2212]/g, '-')
        .replace(/ي|ى/g, 'ی')
        .replace(/ك/g, 'ک'),
    )
    .join('\n');
}

function lineIndex(s) {
  const starts = [0];
  for (let at = s.indexOf('\n'); at >= 0; at = s.indexOf('\n', at + 1)) starts.push(at + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

function* matches(re, s) {
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(s))) {
    yield m;
    if (m[0] === '') re.lastIndex += 1;
  }
}

const count = (value, re) => (value.match(re) ?? []).length;
const digitCount = (value) => count(value, /[0-9]/g);
const number = (value) => Number(value.replace(',', '.'));

// ---------------------------------------------------------------- email

const EMAIL =
  /(?<![\p{L}\p{N}._%+\-])([\p{L}\p{N}._%+\-]+)(?:@|%40)((?:[\p{L}\p{N}\-]+\.)+(?:xn--[A-Za-z0-9\-]+|\p{L}{2,}))(?![\p{L}\p{N}\-])/gu;

const PACKAGE_TAG =
  /^(?:latest|next|beta|alpha|rc|canary|nightly|experimental|stable)(?:\.(?:latest|next|beta|alpha|rc|canary|nightly|experimental|stable|x|[0-9]+))+$/;

function* email(s) {
  for (const m of matches(EMAIL, s)) {
    const [whole, local, rawDomain] = m;
    const domain = rawDomain.toLowerCase();
    const full = `${local}@${domain}`.toLowerCase();
    if (domain === 'users.noreply.github.com') continue;
    // The last one signs off Dependabot's commits.
    if (['noreply@github.com', 'noreply@anthropic.com', 'support@github.com'].includes(full)) continue;
    // "react@next.beta" names a release of a package.
    if (PACKAGE_TAG.test(domain)) continue;
    if (/(?:^|\.)(?:example\.(?:com|net|org)|example|test|invalid|localhost)$/.test(domain)) continue;
    if (/^[0-9]+(?:\.[0-9]+)?x\.(?:png|jpe?g|svg|webp|gif|avif|ico)$/.test(domain)) continue;
    // The part before "@" in an address with a login is a password: the secret rule's job.
    if (/:\/\/[^\s/@]*:$/.test(s.slice(Math.max(0, m.index - 200), m.index))) continue;
    if (local === 'git') {
      const after = s.slice(m.index + whole.length, m.index + whole.length + 2);
      const before = s.slice(Math.max(0, m.index - 12), m.index);
      if (/^:[^\s]/.test(after) || /ssh:\/\/$/i.test(before)) continue;
    }
    yield m.index;
  }
}

// ---------------------------------------------------------------- phone

// Digit groups right after "DE89 3704" belong to an account number, not to a phone.
const IN_IBAN = '(?<![A-Za-z]{2}[0-9]{2}(?: [0-9]{4}){1,7} )';
const PHONE_INTERNATIONAL = new RegExp(
  `${IN_IBAN}(?<![\\p{L}\\p{N}_.+])(\\+|00)[1-9][0-9]{0,2}(?:[ \\-./()]{0,3}[0-9]){5,14}(?![0-9])`,
  'gu',
);
const PHONE_GERMAN_SOURCE =
  /(?<![\p{L}\p{N}_.\-/,+])(\(0[1-9][0-9]{1,4}\) ?[/\-]? ?|0[1-9][0-9]{1,4}(?: ?[/\-] ?| |\.))([0-9]+(?:[ \-][0-9]+){0,8})(?![\p{N}])/;
const PHONE_GERMAN = new RegExp(IN_IBAN + PHONE_GERMAN_SOURCE.source, 'gu');
const PHONE_LABELLED =
  /(?:(?<![\p{L}])(?:tel|telefon|telephone|phone|mobile|mobil|handy|fax|whatsapp)(?:[ \-_]?(?:nr|number|nummer|no))?(?![\p{L}])|تلفن|موبایل)["']?[ .:=#"']{0,4}(0[1-9][0-9]{6,12})(?![0-9])/giu;
const PHONE_URI = /(?<![\p{L}])tel:\+?[0-9][0-9\-.() ]{5,}/giu;
const DOI = /(?<![0-9])10\.[0-9]{4,9}\/[^\s"<>]+/g;

function* phone(s) {
  const dois = [...matches(DOI, s)].map((m) => [m.index, m.index + m[0].length]);
  const inDoi = (at) => dois.some(([a, b]) => at >= a && at < b);

  for (const m of matches(PHONE_INTERNATIONAL, s)) {
    const digits = digitCount(m[0]) - (m[1] === '00' ? 2 : 0);
    if (digits < 8 || digits > 15) continue;
    if (m[1] === '00' && (digits < 10 || !/[ \-/.]/.test(m[0]))) continue;
    if (!inDoi(m.index)) yield m.index;
  }
  for (const m of matches(PHONE_GERMAN, s)) {
    const subscriber = digitCount(m[2]);
    const digits = digitCount(m[0]);
    if (subscriber < 4 || digits < 7 || digits > 14) continue;
    if (m[1].endsWith('.') && subscriber < 5) continue;
    if (/IS[SB]N(?:-1[03])?[: ]*$/.test(s.slice(Math.max(0, m.index - 12), m.index))) continue;
    if (!inDoi(m.index)) yield m.index;
  }
  for (const m of matches(PHONE_LABELLED, s)) yield m.index;
  for (const m of matches(PHONE_URI, s)) yield m.index;
}

// ---------------------------------------------------------------- iban

const IBAN_LENGTHS = Object.fromEntries(
  ('AD24 AE23 AL28 AO25 AT20 AZ28 BA20 BE16 BF28 BG22 BH22 BI27 BJ28 BR29 BY28 CF27 CG27 CH21 CI28 CM27 CR22 ' +
    'CV25 CY28 CZ24 DE22 DJ27 DK18 DO28 DZ26 EE20 EG29 ES24 FI18 FK18 FO18 FR27 GA27 GB22 GE22 GI23 GL18 GQ27 ' +
    'GR27 GT28 GW25 HN28 HR21 HU28 IE22 IL23 IQ23 IR26 IS26 IT27 JO30 KM27 KW30 KZ20 LB28 LC32 LI21 LT20 LU20 ' +
    'LV21 LY25 MA28 MC27 MD24 ME22 MG27 MK19 ML28 MN20 MR27 MT31 MU30 MZ25 NE28 NI28 NL18 NO15 OM23 PK24 PL28 ' +
    'PS29 PT25 QA29 RO24 RS22 RU33 SA24 SC31 SD18 SE24 SI19 SK24 SM27 SN28 SO23 ST25 SV28 TD27 TG28 TL23 TN24 ' +
    'TR26 UA29 VA22 VG24 XK20 YE30')
    .split(' ')
    .map((entry) => [entry.slice(0, 2), Number(entry.slice(2))]),
);

function ibanChecksum(value) {
  let rest = 0;
  for (const c of value.slice(4) + value.slice(0, 4)) {
    const v = parseInt(c, 36);
    rest = (v > 9 ? rest * 100 + v : rest * 10 + v) % 97;
  }
  return rest === 1;
}

function* iban(s) {
  for (const m of matches(/(?<![\p{L}\p{N}])[A-Za-z]{2}[0-9]{2}/gu, s)) {
    const chars = m[0].split('');
    const ends = chars.map((_, i) => m.index + i + 1);
    let at = m.index + 4;
    while (chars.length < 34) {
      if (/[ \-]/.test(s[at] ?? '') && /[A-Za-z0-9]/.test(s[at + 1] ?? '')) at += 1;
      if (!/[A-Za-z0-9]/.test(s[at] ?? '')) break;
      chars.push(s[at]);
      at += 1;
      ends.push(at);
    }
    const known = IBAN_LENGTHS[m[0].slice(0, 2).toUpperCase()];
    const lengths = known ? [known] : Array.from({ length: 20 }, (_, i) => i + 15);
    for (const length of lengths) {
      if (length > chars.length) break;
      if (/[\p{L}\p{N}]/u.test(s[ends[length - 1]] ?? '')) continue;
      const value = chars.slice(0, length).join('');
      // Outside the listed countries, lower case text is far more often a hash.
      if (!known && /[a-z]/.test(value)) continue;
      if (ibanChecksum(value.toUpperCase())) {
        yield m.index;
        break;
      }
    }
  }
}

// ---------------------------------------------------------------- postcode

const STREET = [
  "[\\p{L}.'\\-]*?(?:[Ss]tra(?:ße|sse)|[Ss]tr\\.|STRASSE)",
  "\\p{Lu}[\\p{L}\\-]*?(?:weg|gasse|platz|allee|ring|damm|ufer|chaussee|pfad|steig|hof|markt|brücke|graben|wall|kamp|stieg|berg)",
  '(?:Straße|Strasse|Str\\.|Weg|Gasse|Platz|Allee|Ring|Damm|Ufer)(?: (?:des|der|am|zum|zur|von|vom|an der|auf der|[0-9]{1,2}\\.|\\p{Lu}[\\p{L}\\-]+)){0,3}',
  '(?:Am|An der|An den|Im|In der|In den|Zum|Zur|Auf dem|Auf der|Unter den|Hinter dem|Vor dem|Bei der) \\p{Lu}[\\p{L}\\-]+',
].join('|');
const POSTCODE_STREET = new RegExp(
  `(?<![\\p{L}.'\\-])(?:${STREET}) {1,3}[0-9]{1,4} ?[a-zA-Z]?(?: ?[-/] ?[0-9]{1,4} ?[a-zA-Z]?)?[\\s,·|]{1,6}(?:D ?- ?)?([0-9]{5})(?![\\p{N}])`,
  'gu',
);
const POSTCODE_PREFIX = /(?<![\p{L}\p{N}_\-])D ?- ?[0-9]{5}(?![\p{N}])/gu;
const POSTCODE_LABELLED =
  /(?:PLZ|Postleitzahl|postcode|postal[ _\-]?code|(?<![\p{L}])zip(?:[ _\-]?code)?)["']?[ :=#"']{0,6}(?:D ?- ?)?[0-9]{5}(?![\p{N}])/giu;

function* postcode(s) {
  for (const m of matches(POSTCODE_STREET, s)) yield m.index + m[0].length - 5;
  for (const m of matches(POSTCODE_PREFIX, s)) yield m.index;
  for (const m of matches(POSTCODE_LABELLED, s)) yield m.index;
}

// ---------------------------------------------------------------- coordinates

const GEO_KEY =
  /(?<![\p{L}_])([\p{L}_]*(?:lat|latitude|breitengrad|lon|lng|long|longitude|längengrad|laengengrad))["']?\s{0,3}[:=]\s{0,3}["']?(-?[0-9]{1,3}[.,][0-9]{2,})/giu;
const GEO_PAIR_KEY =
  /(?:coordinates|coords|koordinaten|gps|latlng|latlon|lnglat|geo)["']?\s{0,3}[:=]\s{0,3}[[({"']{0,3}\s{0,3}(-?[0-9]{1,3}\.[0-9]{3,})\s{0,3}[,;]\s{0,3}(-?[0-9]{1,3}\.[0-9]{3,})/giu;
const URL_TEXT = /(?:https?:\/\/|geo:)[^\s"'<>`]+/giu;
const MAP_HOST =
  /(?:google\.[a-z.]+\/maps|maps\.google\.|openstreetmap\.org|maps\.apple\.com|bing\.com\/maps|wego\.here\.com)/i;
const DEGREES =
  /[0-9]{1,2}\.[0-9]{3,} ?° ?[NS][ ,;/]{1,3}[0-9]{1,3}\.[0-9]{3,}|[0-9]{1,2}° ?[0-9]{1,2}['′] ?[0-9]{1,2}(?:\.[0-9]+)?["″] ?[NS][^\n]{0,4}?[0-9]{1,3}°/gu;

function* coordinates(s) {
  const lats = [];
  const lons = [];
  for (const m of matches(GEO_KEY, s)) {
    const last = m[1].split(/_|(?<=\p{Ll})(?=\p{Lu})/u).at(-1).toLowerCase();
    const value = Math.abs(number(m[2]));
    if (['lat', 'latitude', 'breitengrad'].includes(last) && value <= 90) lats.push(m.index);
    if (['lon', 'lng', 'long', 'longitude', 'längengrad', 'laengengrad'].includes(last) && value <= 180) {
      lons.push(m.index);
    }
  }
  for (const a of lats) if (lons.some((b) => Math.abs(a - b) <= 200)) yield a;
  for (const m of matches(GEO_PAIR_KEY, s)) {
    if (Math.abs(number(m[1])) <= 180 && Math.abs(number(m[2])) <= 180) yield m.index;
  }
  for (const m of matches(URL_TEXT, s)) {
    const url = m[0];
    if (/^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/./i.test(url)) yield m.index;
    else if (/^geo:-?[0-9]{1,2}\.[0-9]+,-?[0-9]/i.test(url)) yield m.index;
    else if (
      MAP_HOST.test(url) &&
      (count(url, /-?[0-9]{1,3}\.[0-9]{3,}/g) >= 2 || /mlat=-?[0-9]|#map=[0-9]+\/-?[0-9]/.test(url))
    ) {
      yield m.index;
    }
  }
  for (const m of matches(DEGREES, s)) yield m.index;
}

// ---------------------------------------------------------------- secret

const SECRETS = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/g,
  /PuTTY-User-Key-File-[0-9]/g,
  /AGE-SECRET-KEY-1[0-9A-Z]{40,}/g,
  /sb_secret_[A-Za-z0-9_\-]{16,}/g,
  /sbp_[a-f0-9]{30,}/g,
  /sk-ant-[A-Za-z0-9_\-]{20,}/g,
  /gh[pousr]_[A-Za-z0-9]{30,}/g,
  /github_pat_[A-Za-z0-9_]{40,}/g,
  /eyJ[A-Za-z0-9_\-]{8,}\.eyJ[A-Za-z0-9_\-]{4,}\.[A-Za-z0-9_\-]{8,}/g,
];
const URL_PASSWORD =
  /(?<![a-z0-9+.\-])[a-z][a-z0-9+.\-]*:\/\/[^\s:/@"'`<>]*:([^\s/@"'`]+)@(\[[^\]\s]*\]|[^\s/?#:@"'`,;)]+)/gi;
/** A development database on this machine. */
const LOOPBACK = /^(?:(?:[a-z0-9\-]+\.)*localhost|127(?:\.[0-9]{1,3}){3}|\[::1\]|0\.0\.0\.0)$/i;
const PLACEHOLDER = /^(?:<[^>]*>|\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*|\{\{?[^}]*\}\}?|\*+|\.{3}|x{3,}|%s)$/i;
const TOKEN_VALUES = [
  /(?<![\p{L}])bearer[ \t]+([A-Za-z0-9._~+/=\-]{20,})/giu,
  /(?:(?:access|refresh|session|auth)[_\-]?(?:token|key)|client[_\-]?secret|api[_\-]?secret)["']?\s{0,3}[:=]\s{0,3}["'`]?([A-Za-z0-9_\-.+/=]{20,})/giu,
  /(?:cookie:[^\n]{0,200}?|(?<![\p{L}\p{N}_])(?:sessionid|session_id|connect\.sid))=([A-Za-z0-9%_\-.]{24,})/giu,
];

/** A random-looking value, not an identifier, a property path or a slug. */
const looksRandom = (value) =>
  digitCount(value) >= 2 &&
  /[A-Za-z]/.test(value) &&
  !/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/.test(value) &&
  !/^[a-z]+(?:[\-_][a-z0-9]+)*$/.test(value) &&
  !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function* secret(s) {
  for (const re of SECRETS) for (const m of matches(re, s)) yield m.index;
  for (const m of matches(URL_PASSWORD, s)) {
    if (!PLACEHOLDER.test(m[1]) && !LOOPBACK.test(m[2].replace(/\.+$/, ''))) yield m.index;
  }
  for (const re of TOKEN_VALUES) for (const m of matches(re, s)) if (looksRandom(m[1])) yield m.index;
}

// ---------------------------------------------------------------- home-path

const UNIX_HOME = /\/(?:home|Users)\/([^\s/\\"'`<>()[\]{}:;,|?*=&#]+)/g;
const WINDOWS_HOME = /(?<![\p{L}])[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)([^\\/"'`<>:*?|\s%${}]+)/giu;
const ENCODED_HOME = /(?:projects\/|claude-[0-9]+\/)-(?:var-)?(?:home|Users)-([A-Za-z0-9._]+)/g;

function isUserName(raw) {
  const name = raw.replace(/\.+$/, '');
  return name !== '' && !/^[$%{]/.test(name) && !['runner', 'Public', 'Default', 'Shared'].includes(name);
}

function* homePath(s) {
  for (const m of matches(UNIX_HOME, s)) {
    if (!isUserName(m[1])) continue;
    const before = s.slice(Math.max(0, m.index - 200), m.index);
    const run = /[^\s"'`([{<>|,;=]*$/.exec(before)[0];
    if (/^https?:\/\//i.test(run)) continue;
    // "src/home/page" is a folder of a project; everything else is a home folder.
    const relative = run !== '' && !/^(?:\/|~$|file:|-{1,2}[A-Za-z]$)/i.test(run) && !run.endsWith(':');
    if (!relative) yield m.index;
  }
  for (const m of matches(WINDOWS_HOME, s)) if (isUserName(m[1])) yield m.index;
  for (const m of matches(ENCODED_HOME, s)) if (isUserName(m[1])) yield m.index;
}

// ---------------------------------------------------------------- session-link

const SESSION_LINK =
  /claude\.ai\/(?:(?:chat|share|project|artifacts?|public\/artifacts)\/|code\/(?:(?:artifact|session)\/)?)(?=[A-Za-z0-9_\-]*[0-9])[A-Za-z0-9_\-]{8,}/gi;

function* sessionLink(s) {
  for (const m of matches(SESSION_LINK, s)) yield m.index;
}

// ---------------------------------------------------------------- password

// A password written out as a value. Variables, placeholders and values that are
// put together at run time pass.
const PASSWORD_NAME = '(?:pass(?:word|wd|wort|phrase)|kennwort|(?<![a-z])pwd|_pass(?![a-z]))';
// Names that mean other things too: only a value that looks like a password counts.
const SHORT_NAME = '(?<![a-z])(?:pass|psk)(?![a-z])';
const quoted = (name) =>
  new RegExp(
    `${name}["']?[ \\t]{0,3}(?::=|=>|:|=)[ \\t]{0,3}(["'\`])((?:(?!\\1)[^\\n\\\\]){1,200})\\1(?![ \\t]*(?:\\+|\\.(?:join|repeat|concat)\\b))`,
    'giu',
  );
// Without quotes only where the line is an assignment, or after a command option.
const assigned = (name) =>
  new RegExp(
    `^[ \\t]*(?:export[ \\t]+|-[ \\t]+)?[A-Za-z0-9_.\\-]{0,60}${name}[ \\t]{0,3}[:=][ \\t]{0,3}([^\\s"'\`#,;]{4,200})[ \\t]*(?=$|#)`,
    'gimu',
  );
const PASSWORD_QUOTED = quoted(PASSWORD_NAME);
const PASSWORD_LINE = assigned(PASSWORD_NAME);
const SHORT_QUOTED = quoted(SHORT_NAME);
const SHORT_LINE = assigned(SHORT_NAME);
const likePassword = (value) => value.length >= 8 && /\p{L}/u.test(value) && /[0-9!@#$%^&*+=?]/.test(value);
const PASSWORD_OPTION = /--(?:password|passwd|pwd)(?:=| )([^\s"'`#,;]{4,200})/giu;
const NOT_A_PASSWORD = new RegExp(
  [
    // Placeholders and variables.
    '^(?:<.*>|%.*%|\\{.*\\}|\\*+|•+|\\.{3,}|…|x{3,})$',
    '^\\$|\\$\\{|\\{\\{',
    // Labels, types and the defaults of a local development database.
    '^(?:password|passwort|kennwort|passwd|pwd|required|optional|string|hidden|hashed|redacted|secret|undefined|invalid|missing|postgres|example|change[-_]?me|your[-_]?password)$',
    // A path, an address or a property such as input.password.
    '^(?:\\.{0,2}/|https?:)',
    '^[A-Za-z_][A-Za-z0-9_]*(?:\\??\\.[A-Za-z_][A-Za-z0-9_]*)+$',
    // current-password, reset_password
    '^[a-z]+(?:[-_][a-z]+)+$',
  ].join('|'),
  'i',
);
// A word alone, such as a label in a translation, is not taken for one.
const looksChosen = (value) => !/\s/.test(value) && (/[^\p{L}]/u.test(value) || /\p{Ll}\p{Lu}/u.test(value));

function* password(s) {
  for (const m of matches(PASSWORD_QUOTED, s)) {
    // In prose, backticks mark a name of code: only a digit or a symbol counts there.
    if (m[1] === '`' && !/[0-9!@#$%^&*+=]/.test(m[2])) continue;
    if (!NOT_A_PASSWORD.test(m[2]) && looksChosen(m[2])) yield m.index;
  }
  for (const re of [PASSWORD_LINE, PASSWORD_OPTION]) {
    for (const m of matches(re, s)) {
      const value = m[1];
      // A call, a list or a type is code.
      if (/[()[\]{}<>|]/.test(value) || !/[0-9!@#$%^&*+=?]/.test(value)) continue;
      if (!NOT_A_PASSWORD.test(value)) yield m.index;
    }
  }
  for (const [re, group] of [[SHORT_QUOTED, 2], [SHORT_LINE, 1]]) {
    for (const m of matches(re, s)) {
      const value = m[group];
      if (looksChosen(value) && likePassword(value) && !/[()[\]{}<>|]/.test(value) && !NOT_A_PASSWORD.test(value)) yield m.index;
    }
  }
}

// ---------------------------------------------------------------- private-host

const OCTET = '(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])';
// 10/8, 172.16/12, 192.168/16 and 100.64/10.
const PRIVATE_IP = new RegExp(
  `(?<![0-9.]|(?<![a-z])v)(?:10(?:\\.${OCTET}){3}|172\\.(?:1[6-9]|2[0-9]|3[01])(?:\\.${OCTET}){2}|192\\.168(?:\\.${OCTET}){2}|100\\.(?:6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])(?:\\.${OCTET}){2})(?![0-9]|\\.[0-9])`,
  'gi',
);
// The ranges themselves, as a document names them.
const RANGE_BASE = /^(?:10\.0\.0\.0|172\.16\.0\.0|192\.168\.0\.0|100\.64\.0\.0)$/;
// Names only a home network or a tailnet knows. A suffix alone names no machine.
const LOCAL_HOST =
  /(?<![\p{L}\p{N}_\-.])((?:[\p{L}\p{N}](?:[\p{L}\p{N}\-]{0,61}[\p{L}\p{N}])?\.){1,12})(?:ts\.net|fritz\.box|local|lan|home\.arpa)(?![\p{L}\p{N}_\-([]|\.[\p{L}\p{N}])/giu;
// settings.local or this.lan in code.
const CODE_NAMES = /^(?:this|self|env|settings|config|process\.env|import\.meta\.env)\.$/i;

function* privateHost(s) {
  for (const m of matches(PRIVATE_IP, s)) if (!RANGE_BASE.test(m[0])) yield m.index;
  for (const m of matches(LOCAL_HOST, s)) if (!CODE_NAMES.test(m[1])) yield m.index;
}

// ---------------------------------------------------------------- birth-date

const MONTH_NAME =
  '(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|januar|februar|märz|mai|juni|juli|oktober|dezember)(?![\\p{L}])';
const BIRTH_DATE = [
  // 3.4.1980, 1980-04-03, 3/4/80, and 1359/01/23 of the Persian calendar
  '[0-3]?[0-9]\\.[01]?[0-9]\\.(?:(?:19|20)?[0-9]{2})?',
  '(?:1[34]|19|20)[0-9]{2}[-/.][01]?[0-9][-/.][0-3]?[0-9]',
  '[0-3]?[0-9]/[0-3]?[0-9]/(?:19|20)?[0-9]{2}',
  `[0-3]?[0-9](?:st|nd|rd|th|\\.)? (?:of )?${MONTH_NAME}`,
  `${MONTH_NAME}\\.? [0-3]?[0-9](?![0-9])`,
].join('|');
const BIRTH_WORD =
  '(?:born|geboren|geb\\.|d\\.o\\.b\\.?|dob|date[ _\\-]?of[ _\\-]?birth|birth[ _\\-]?(?:date|day)|geburts(?:tag|datum)|متولد|تاریخ ?تولد|تولد)';
const BIRTH = new RegExp(`(?<![\\p{L}])${BIRTH_WORD}(?![\\p{Ll}])[^0-9\\n]{0,20}?(?<![0-9])(?:${BIRTH_DATE})(?![0-9])`, 'giu');

function* birthDate(s) {
  for (const m of matches(BIRTH, s)) yield m.index;
}

// ---------------------------------------------------------------- calorie-target

const COMPOUND =
  /(?:calories?|kalorien|kcal)[ _\-]?(?:target|goal|budget|limit|ziel|bedarf|intake|allowance)|(?:target|goal|daily|tages|ziel)[ _\-]?(?:kcal|calorie|kalorien|ziel)|(?<![\p{L}])(?:tdee|bmr)(?![\p{L}])|grundumsatz|gesamtumsatz|energiebedarf|کالری ?(?:روزانه|هدف)|هدف ?کالری/giu;
const CALORIE = /kcal|kalorie|calorie|کالری|(?<![\p{L}])cals?(?![\p{L}])/giu;
const TARGET = /target|goal|(?<![\p{L}])ziel|ziel(?![\p{L}])|budget|deficit|defizit|intake|sollwert|هدف/giu;
const PER_DAY =
  /per day|(?<![\p{L}])a day(?![\p{L}])|daily|\/ ?(?:day|tag|d)(?![\p{L}])|per diem|pro tag|täglich|taeglich|am tag|tagesbedarf|روزانه|در روز|روزی/giu;
const AMOUNT = /(?<![\p{N}_])(?:[1-9][.,' ]?[0-9]{3}|[1-9][0-9]{2})(?![\p{N}])/gu;
const OTHER_UNIT =
  /^ ?(?:g|mg|µg|ml|l|cl|kg|cm|mm|€|eur|%|ms|s|px|kb|mb|chars?|characters?|zeichen|tokens?|lines?|zeilen|offers?|angebote)(?![\p{L}])/iu;
// A food label gives one amount of energy in both units: "... kJ / ... kcal".
const KJ_BEFORE = /([0-9]{1,2}[.,' ]?[0-9]{3}|[0-9]{3}) ?kj ?[(/] ?$/i;
const KJ_AFTER = /^ ?kcal ?[(/] ?([0-9]{1,2}[.,' ]?[0-9]{3}|[0-9]{3}) ?kj/i;

/** Whether the number is the kilocalorie twin of a kilojoule value beside it. */
function onLabel(value, before, after) {
  const m = KJ_BEFORE.exec(before) ?? KJ_AFTER.exec(after);
  return m !== null && Math.abs(Number(m[1].replace(/[.,' ]/g, '')) / 4.184 - value) <= value * 0.03;
}
const MONTH =
  /(?:january|february|march|april|may|june|july|august|september|october|november|december|januar|februar|märz|mai|juni|juli|oktober|dezember) $/i;

/** Words grouped by their line, for the look around a number. They come in order. */
function byLine(words) {
  const lines = new Map();
  for (const word of words) {
    if (!lines.has(word.line)) lines.set(word.line, []);
    lines.get(word.line).push(word);
  }
  return lines;
}

/**
 * Whether a word is within 40 characters, on the same or a neighbouring line.
 * Searched by halves: a long line holds very many words.
 */
function isNear(lines, start, end, line) {
  return [line - 1, line, line + 1].some((at) => {
    const words = lines.get(at);
    if (!words) return false;
    let lo = 0;
    let hi = words.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      // No word here is longer than 100 characters.
      if (words[mid].start < start - 140) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < words.length && words[i].start <= end + 40; i += 1) {
      if (start - words[i].end <= 40) return true;
    }
    return false;
  });
}

function* calorieTarget(s, lineOf) {
  let context = null;
  for (const m of matches(AMOUNT, s)) {
    const value = Number(m[0].replace(/[.,' ]/g, ''));
    if (value < 800 || value > 6000) continue;
    const start = m.index;
    const end = start + m[0].length;
    const before = s.slice(Math.max(0, start - 16), start);
    const after = s.slice(end, end + 16);
    if (/^-[0-9]{2}-[0-9]{2}/.test(after) || /[0-9]{2}[./\-][0-9]{2}[./\-]$/.test(before)) continue;
    if (/^[.,][0-9]/.test(after) && !/^[.,]0{1,2}(?![0-9])/.test(after)) continue;
    if (/[0-9][.,]$/.test(before)) continue;
    if (MONTH.test(before) || OTHER_UNIT.test(after) || isKilojoule(s, start, end)) continue;
    if (onLabel(value, before, after)) continue;

    context ??= [COMPOUND, CALORIE, TARGET, PER_DAY].map((re) =>
      byLine([...matches(re, s)].map((w) => ({ start: w.index, end: w.index + w[0].length, line: lineOf(w.index) }))),
    );
    const line = lineOf(start);
    const [compound, calorie, target, perDay] = context.map((words) => isNear(words, start, end, line));
    if (compound || (calorie && (target || perDay))) yield start;
  }
}

// ---------------------------------------------------------------- body-data

const STYLE_WORDS = /(?:font|line)-(?:weight|height)|(?:max|min)-(?:width|height|weight|age)/giu;
// What a product weighs says nothing about a person.
const PRODUCT_WEIGHT =
  /(?<![\p{L}])(?:net|drained|gross|product|packed|package|packaging|pack|shipping|total|dry|serving|portion|filling|item)[ _\-]?weights?|(?:netto|brutto|abtropf|füll|verpackungs|versand|produkt)[ \-]?gewicht|وزن ?خالص/giu;
// "weight" and "height" alone may also be about a thing, so only body sizes count.
const MEASURED = /weigh|height|gewicht/iu;
const PERSON = new RegExp(
  [
    "(?<![\\p{L}])(?:tall|age|aged|old|body|person|man|woman|male|female|wife|husband|partner|girlfriend|boyfriend|son|daughter|child|children|kid|baby|my|i am|i'm|he is|she is|bmi)(?![\\p{L}])",
    '(?<![\\p{L}])(?:größe|groesse|alter|alt|wiege|wiegt|wiegen|groß|körper|mann|frau|partnerin|kind|sohn|tochter|mein|meine|meiner|meinem|ich bin|er ist|sie ist)(?![\\p{L}])',
    '(?<![\\p{L}])(?:وزن|وزنم|قد|قدم|سن|سنم|همسر|همسرم|مرد|زن|کودک|بچه|من|شوهر|سالمه|سالشه)(?![\\p{L}])',
  ].join('|'),
  'iu',
);
const MEASURE =
  /(?<![\p{L}\p{N}.,_])([0-9]{1,3}(?:[.,][0-9]{1,2})?) ?-?(kg|kgs|kilos?|kilograms?|kilogramm|cm|centimet(?:er|re)s?|zentimeter|years?(?:[ -]old)?|yrs?|y\/o|yo|jahren?|j(?:ä|ae)hrig(?:e[rmns]?)?|سالمه|سالشه|ساله|سال|کیلو ?گرم|کیلو|سانتی ?متر|سانت)(?![\p{L}])/giu;
const METRES = /(?<![\p{N}.,])[12][.,][0-9]{2} ?m(?![\p{L}²³])/giu;
const BODY_KEY =
  /(?:(?:weight|gewicht)_?(?:in_?)?(?:kg|kilos?)|(?:height|groesse|größe)_?(?:in_?)?cm|age_?(?:in_?)?years|body_?weight|k(?:ö|oe)rpergewicht)["']?[ \t]{0,3}[:=][ \t]{0,3}["']?[1-9][0-9]/giu;
// The weight a person starts from or aims at, as a field.
const GOAL_KEY =
  /(?:start(?:ing)?|current|target|goal|initial|ideal|latest|ziel)[_\-]?(?:body[_\-]?)?(?:weight|gewicht)["']?[ \t]{0,3}[:=][ \t]{0,3}["']?([1-9][0-9]{1,2}(?:\.[0-9]{1,2})?)(?![\p{N}]| ?(?:g|mg|ml|px)(?![\p{L}]))/giu;
const AGE_KEY = /(?<![\p{L}\p{N}_\-])(?:age|alter)["']?[ \t]{0,3}[:=][ \t]{0,3}["']?([0-9]{1,3})(?![\p{N}.])/giu;
const BMI = [
  /(?<![\p{L}])bmi(?![\p{L}])[^0-9\n]{0,25}([0-9]{2}(?:[.,][0-9]{1,2})?)(?![\p{N}])/giu,
  /(?<![\p{N}.,])([0-9]{2}(?:[.,][0-9]{1,2})?) ?bmi(?![\p{L}])/giu,
];
// "below BMI 18.5" or "bmi >= 25" states a limit of medicine, not somebody's value.
const COMPARISON = '(?:(?<![\\p{L}])(?:below|under|above|over|at least|at most|less than|more than|unter|über)|[<>≤≥]=?)';
const LIMIT_BEFORE = new RegExp(`${COMPARISON} ?(?:an? |the )?$`, 'iu');
const LIMIT_BETWEEN = new RegExp(COMPARISON, 'iu');
const LIMIT_AFTER = /^ ?(?:or (?:more|less|higher|lower)|(?:and|or) (?:above|below|over|under))(?![\p{L}])/iu;
const LIMITS = /(?<![\p{L}])(?:limits?|thresholds?|cut-?offs?|grenzwerte?)(?![\p{L}])/iu;
// Where underweight begins: the one boundary often written without a word around it.
const UNDERWEIGHT = 18.5;
// A line that speaks of somebody states their value, limit word or not.
const SOMEBODY =
  /(?<![\p{L}])(?:my|i|i'm|he|she|his|her|their|partner|wife|husband|girlfriend|boyfriend|mine|mein|meine|ich|er|sie|sein|seine|ihr|ihre)(?![\p{L}])|(?<![\p{L}])من(?![\p{L}])/iu;

function* bodyMassIndex(s) {
  for (const re of BMI) {
    for (const m of matches(re, s)) {
      const value = number(m[1]);
      if (value < 10 || value > 80) continue;
      const end = m.index + m[0].length;
      const line = s.slice(s.lastIndexOf('\n', m.index) + 1, s.indexOf('\n', end) >>> 0);
      if (!SOMEBODY.test(line)) {
        const before = s.slice(Math.max(0, m.index - 24), m.index);
        const compared = LIMIT_BEFORE.test(before) || LIMIT_BETWEEN.test(m[0]) || LIMIT_AFTER.test(s.slice(end, end + 16));
        // Limits are round: "over 30" is one, "over 31.4" is somebody.
        if ((compared || LIMITS.test(line)) && (Number.isInteger(value) || value === UNDERWEIGHT)) continue;
        if (value === UNDERWEIGHT) continue;
      }
      yield m.index;
    }
  }
}

function plausible(value, unit) {
  if (/^(?:kg|kil|کیلو)/i.test(unit)) return value >= 2 && value <= 400;
  if (/^(?:cm|cent|zent|سانت)/i.test(unit)) return value >= 30 && value <= 260;
  return value >= 1 && value <= 120;
}

/** Whether a number beside "weight" or "height" alone can be a person's. */
function bodySize(value, unit) {
  if (/^(?:kg|kil|کیلو)/i.test(unit)) return value >= 30;
  if (/^(?:cm|cent|zent|سانت)/i.test(unit)) return value >= 80;
  return true;
}

// A column of a table: "| Name | Weight (kg) |" or "name,weight,height".
const COLUMN =
  /^(?:(?:body|start(?:ing)?|current|target|goal|initial|latest|ideal|ziel|aktuelles)[ _\-]?)?(weight|gewicht|körpergewicht|وزن|height|größe|groesse|körpergröße|قد)(?:[ _]?[([]?(?:in )?(?:kg|cm)[)\]]?)?$/iu;
const WEIGHT_COLUMN = /gewicht|weight|وزن/iu;
const CELL = /^([0-9]{2,3}(?:[.,][0-9]{1,2})?)(?: ?(?:kg|cm))?$/;
const bare = (cell) => cell.replace(/^[\s*_`"']+|[\s*_`"']+$/g, '');

function* tableRows(s) {
  let table = null;
  let offset = 0;
  for (const line of s.split('\n')) {
    const at = offset;
    offset += line.length + 1;
    if (table) {
      const cells = line.split(table.delimiter);
      if (cells.length === table.width) {
        for (const { index, weight } of table.columns) {
          const m = CELL.exec(bare(cells[index]));
          const value = m ? number(m[1]) : 0;
          if (value >= (weight ? 30 : 100) && value <= (weight ? 300 : 230)) yield at;
        }
        continue;
      }
      table = null;
    }
    for (const delimiter of ['|', '\t', ';', ',']) {
      if (!line.includes(delimiter)) continue;
      const cells = line.split(delimiter);
      // The same table turned round: the first cell names what the row holds.
      const first = cells.findIndex((cell) => bare(cell) !== '');
      const head = first < 0 ? null : COLUMN.exec(bare(cells[first]));
      if (head) {
        const weight = WEIGHT_COLUMN.test(head[1]);
        const inRange = (cell) => {
          const m = CELL.exec(bare(cell));
          const value = m ? number(m[1]) : 0;
          return value >= (weight ? 30 : 100) && value <= (weight ? 300 : 230);
        };
        if (cells.slice(first + 1).some(inRange)) yield at;
      }
      const columns = [];
      cells.forEach((cell, index) => {
        const m = COLUMN.exec(bare(cell));
        if (m) columns.push({ index, weight: WEIGHT_COLUMN.test(m[1]) });
      });
      if (columns.length) {
        table = { delimiter, width: cells.length, columns };
        break;
      }
    }
  }
}

// A weight and a height written close together. Either alone could be anything.
const pairKey = (names) =>
  new RegExp(
    `(?<![\\p{L}\\-])(?:${names})["']?[ \\t]{0,3}[:=][ \\t]{0,3}["']?([1-9][0-9]{1,2})(?![\\p{N}]| ?(?:g|mg|ml|px|%)(?![\\p{L}]))`,
    'giu',
  );
const PAIR_WEIGHT = pairKey('weight|gewicht|وزن');
const PAIR_HEIGHT = pairKey('height|größe|groesse|قد');

function* weightAndHeight(s) {
  const inRange = (re, low, high) =>
    [...matches(re, s)].filter((m) => +m[1] >= low && +m[1] <= high).map((m) => m.index);
  const heights = inRange(PAIR_HEIGHT, 100, 230);
  let next = 0;
  for (const at of inRange(PAIR_WEIGHT, 30, 300)) {
    while (next < heights.length && heights[next] < at - 200) next += 1;
    if (next < heights.length && heights[next] <= at + 200) yield at;
  }
}

function* bodyData(s) {
  let offset = 0;
  let previous = '';
  const quiet = (text) => text.replace(STYLE_WORDS, (w) => '_'.repeat(w.length)).replace(PRODUCT_WEIGHT, (w) => '_'.repeat(w.length));
  for (const raw of s.split('\n')) {
    const line = quiet(raw);
    const heading = /:\s*$/.test(previous) ? previous : '';
    const person = PERSON.test(line) || PERSON.test(heading);
    if (person || MEASURED.test(line) || MEASURED.test(heading)) {
      for (const m of matches(MEASURE, line)) {
        const value = number(m[1]);
        if (plausible(value, m[2]) && (person || bodySize(value, m[2]))) yield offset + m.index;
      }
      for (const m of matches(METRES, line)) yield offset + m.index;
    }
    previous = line;
    offset += raw.length + 1;
  }
  yield* tableRows(s);
  yield* weightAndHeight(s);
  for (const m of matches(BODY_KEY, s)) yield m.index;
  for (const m of matches(GOAL_KEY, s)) if (+m[1] >= 30 && +m[1] <= 300) yield m.index;
  for (const m of matches(AGE_KEY, s)) if (+m[1] >= 10 && +m[1] <= 110) yield m.index;
  yield* bodyMassIndex(s);
}

// ---------------------------------------------------------------- text

const TEXT_RULES = {
  email,
  phone,
  iban,
  postcode,
  coordinates,
  secret,
  password,
  'private-host': privateHost,
  'birth-date': birthDate,
  'home-path': homePath,
  'session-link': sessionLink,
  'calorie-target': calorieTarget,
  'body-data': bodyData,
};
const SAMPLE_RULES = new Set(['calorie-target', 'body-data', 'birth-date']);

export const TEXT_RULE_NAMES = Object.keys(TEXT_RULES);

/** General rules over a text, before any marker is looked at. */
export function generalFindings(text, { sample = false } = {}) {
  const s = plain(text);
  const lineOf = lineIndex(s);
  const found = [];
  for (const [rule, run] of Object.entries(TEXT_RULES)) {
    if (sample && SAMPLE_RULES.has(rule)) continue;
    const lines = new Set();
    for (const offset of run(s, lineOf)) lines.add(lineOf(offset));
    for (const line of lines) found.push({ rule, line });
  }
  return found.sort((a, b) => a.line - b.line);
}

export function isSample(name, text) {
  if (splitLines(text).slice(0, 5).some((line) => /privacy:[ \t]*sample-data(?![\w\-])/.test(line))) return true;
  if (!/\.json$/i.test(name)) return false;
  try {
    return JSON.parse(text)?.privacy === 'sample-data';
  } catch {
    return false;
  }
}

function allowedOn(line) {
  const names = new Set();
  for (const m of line.matchAll(/privacy-allow:[ \t]*([a-z\-]+(?:[ \t]*,[ \t]*[a-z\-]+)*)/g)) {
    for (const name of m[1].split(',')) names.add(name.trim());
  }
  return names;
}

/**
 * Every rule over a text. `terms` is null where only the general rules run.
 * `allowed` counts the findings a privacy-allow marker removed.
 */
export function scanText(text, { terms = null, sample = false } = {}) {
  const lines = splitLines(text);
  let allowed = 0;
  const findings = generalFindings(text, { sample }).filter(({ rule, line }) => {
    if (NEVER_ALLOWED.has(rule) || !allowedOn(lines[line - 1] ?? '').has(rule)) return true;
    allowed += 1;
    return false;
  });
  if (terms) findings.push(...matchTerms(terms, text));
  return { findings, allowed };
}

/** Rules over a path, a ref name or another single name. */
export function scanName(name, { terms = null } = {}) {
  const rules = new Set();
  for (const variant of new Set([name, name.replaceAll('/', ' ')])) {
    for (const { rule } of generalFindings(variant)) rules.add(rule);
    if (terms) for (const { rule } of matchTerms(terms, variant)) rules.add(rule);
  }
  return [...rules];
}

// ---------------------------------------------------------------- files

const REFUSED_EXTENSIONS = new Set(
  [
    'pdf',
    'zip tar gz tgz bz2 tbz xz txz 7z rar zst br lz4 jar apk iso dmg',
    'doc docx docm xls xlsx xlsm ppt pptx odt ods odp odg pages numbers key rtf',
    'db db3 sqlite sqlite3 mdb accdb dump realm kdbx',
    'gif webp heic heif avif tif tiff bmp ico raw cr2 nef arw dng psd xcf',
    'vcf ics gpx kml kmz mbox eml msg p12 pfx',
  ]
    .join(' ')
    .split(' '),
);
const RECEIPT_NAME = /receipt|kassenbon|quittung|rechnung|beleg|e-?bon|(?:^|[\-_. ])bon(?:[\-_. ]|$)/;
const RECEIPT_EXTENSIONS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'heic', 'txt', 'json', 'csv', 'xml', 'html', 'htm']);
const EXPORT_EXTENSIONS = new Set(['json', 'jsonl', 'ndjson', 'csv', 'tsv', 'txt', 'xml']);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg']);

const startsWith = (buf, bytes, at = 0) =>
  buf.length >= at + bytes.length && buf.subarray(at, at + bytes.length).equals(Buffer.from(bytes, 'latin1'));

const PNG_SIGNATURE = '\x89PNG\r\n\x1a\n';
const isPng = (buf) => startsWith(buf, PNG_SIGNATURE);
const isJpeg = (buf) => startsWith(buf, '\xff\xd8\xff');

/** Archives, documents, databases and pictures, whatever they are called. */
function refusedContent(buf) {
  return (
    ['%PDF-', 'PK\x03\x04', 'PK\x05\x06', '\x1f\x8b\x08', 'BZh', '\xfd7zXZ\x00', '7z\xbc\xaf\x27\x1c', 'Rar!\x1a',
      '\x28\xb5\x2f\xfd', 'SQLite format 3\x00', '\xd0\xcf\x11\xe0', 'GIF87a', 'GIF89a', 'II*\x00', 'MM\x00*']
      .some((magic) => startsWith(buf, magic)) ||
    (startsWith(buf, 'RIFF') && startsWith(buf, 'WEBP', 8)) ||
    startsWith(buf, 'ftyp', 4)
  );
}

export function decodeText(buf) {
  if (buf.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return null;
  }
}

function refusedName(filePath) {
  const lower = filePath.toLowerCase();
  const name = lower.split('/').at(-1);
  const extension = name.includes('.') ? name.split('.').at(-1) : '';
  return (
    name.startsWith('.env') ||
    name.endsWith('.env') ||
    name.startsWith('cave-shopping-') ||
    /^(?:receipts|exports)\//.test(lower) ||
    REFUSED_EXTENSIONS.has(extension) ||
    (RECEIPT_EXTENSIONS.has(extension) && RECEIPT_NAME.test(name)) ||
    (EXPORT_EXTENSIONS.has(extension) && /(?:^|[\-_. ])export(?:[\-_. ]|$)/.test(name))
  );
}

/** An export of the app. Documents that only mention the format are not data files. */
function isExport(filePath, text) {
  if (!/^\uFEFF?\s*[[{]/.test(text) && !/\.(?:json|jsonl|ndjson|json5)$/i.test(filePath)) return false;
  return /"kind"\s*:\s*"cave_shopping\\?\//.test(text);
}

/** EXIF, XMP, IPTC, comments, unknown blocks, data after the end or a broken file. */
export function hasImageMetadata(buf) {
  if (isPng(buf)) {
    const known = new Set(
      'IHDR PLTE IDAT IEND tRNS cHRM gAMA iCCP sBIT sRGB cICP mDCv cLLi bKGD hIST pHYs sPLT tIME acTL fcTL fdAT'.split(' '),
    );
    let at = 8;
    while (at + 12 <= buf.length) {
      const length = buf.readUInt32BE(at);
      const type = buf.toString('latin1', at + 4, at + 8);
      if (!known.has(type) || at + 12 + length > buf.length) return true;
      at += 12 + length;
      if (type === 'IEND') return buf.subarray(at).some((b) => b !== 0);
    }
    return true;
  }
  if (!isJpeg(buf)) return true;
  let at = 2;
  while (at + 1 < buf.length) {
    if (buf[at] !== 0xff) return true;
    while (buf[at + 1] === 0xff) at += 1;
    const marker = buf[at + 1];
    at += 2;
    if (marker === 0xd9) return buf.subarray(at).some((b) => b !== 0);
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (at + 2 > buf.length) return true;
    const length = buf.readUInt16BE(at);
    if (length < 2 || at + length > buf.length) return true;
    const data = buf.subarray(at + 2, at + length);
    if (marker === 0xfe) return true;
    if (marker >= 0xe0 && marker <= 0xef) {
      const harmless =
        (marker === 0xe0 && startsWith(data, 'JFIF\x00')) ||
        (marker === 0xe2 && startsWith(data, 'ICC_PROFILE\x00')) ||
        (marker === 0xee && startsWith(data, 'Adobe'));
      if (!harmless) return true;
    }
    at += length;
    if (marker === 0xda) {
      // Skip the picture data up to the next real marker.
      while (
        at + 1 < buf.length &&
        !(buf[at] === 0xff && buf[at + 1] !== 0x00 && buf[at + 1] !== 0xff && !(buf[at + 1] >= 0xd0 && buf[at + 1] <= 0xd7))
      ) {
        at += 1;
      }
    }
  }
  return true;
}

function embeddedImageLines(text) {
  const lineOf = lineIndex(text);
  const lines = new Set();
  for (const m of matches(/data:image\/(?:png|jpe?g);base64,([A-Za-z0-9+/=]+)/gi, text)) {
    if (hasImageMetadata(Buffer.from(m[1], 'base64'))) lines.add(lineOf(m.index));
  }
  return [...lines];
}

// Hashes in lock files hold short names by chance.
const withoutIntegrity = (text) =>
  text.replace(/("integrity"[ \t]*:[ \t]*")(?:sha(?:1|256|384|512)-[A-Za-z0-9+/=]+ ?)+(")/g, '$1$2');

/**
 * One file: its path, then its content. `mode` is the Git mode, `size` the real
 * size (content may be left out for a file that is too large).
 * Findings carry `line: null` when they are about the path or the file as a whole.
 */
export function scanFile(
  { path, mode = '100644', content, size = content?.length ?? 0 },
  { terms = null, binaryTypes = [] } = {},
) {
  const findings = scanName(path, { terms }).map((rule) => ({ rule, line: null, where: 'path' }));
  let allowed = 0;
  const file = (rule) => findings.push({ rule, line: null, where: 'file' });
  const addText = (text, sample) => {
    const result = scanText(text, { terms, sample });
    allowed += result.allowed;
    findings.push(...result.findings.map((f) => ({ ...f, where: 'content' })));
  };
  const done = () => ({ findings, allowed });

  if (mode === '160000') return done();
  if (mode === '120000') {
    if (!content) throw new PrivacyError('a link could not be read');
    for (const rule of scanName(content.toString('utf8'), { terms })) {
      findings.push({ rule, line: 1, where: 'content' });
    }
    return done();
  }

  const extension = /\.([^./]+)$/.exec(path)?.[1].toLowerCase() ?? '';
  const extraType = binaryTypes.includes(extension) && !IMAGE_EXTENSIONS.has(extension);
  // A large file is refused and still read: an exception for its type must not
  // let a secret or a listed word through.
  if (size > MAX_BYTES) file('file-type');
  if (size > MAX_SCAN_BYTES) {
    file('unreadable');
    return done();
  }
  if (!content) throw new PrivacyError('a file could not be read');
  if (refusedName(path) && !extraType && size <= MAX_BYTES) file('file-type');

  if (isPng(content) || isJpeg(content)) {
    const matching = isPng(content) ? extension === 'png' : extension === 'jpg' || extension === 'jpeg';
    if (!matching || !binaryTypes.includes(extension)) file('file-type');
    if (hasImageMetadata(content)) file('image-metadata');
    return done();
  }
  if (IMAGE_EXTENSIONS.has(extension)) file('file-type');
  if (!extraType && refusedContent(content)) file('file-type');

  const text = decodeText(content);
  if (text === null) {
    if (!extraType) file('file-type');
    else addText(content.toString('latin1'), false);
    return done();
  }
  // Git LFS sends the content itself around these hooks.
  if (/^version https:\/\/(?:git-lfs|hawser)\.github\.com\/spec\//.test(text)) file('file-type');
  if (isExport(path, text)) file('file-type');
  const lock = /(?:^|\/)(?:package-lock|npm-shrinkwrap)\.json$/.test(path);
  const body = lock ? withoutIntegrity(text) : text;
  addText(body, isSample(path, text));
  for (const line of embeddedImageLines(body)) findings.push({ rule: 'image-metadata', line, where: 'content' });

  const seen = new Set();
  return {
    findings: findings.filter((f) => {
      const key = `${f.where}:${f.line}:${f.rule}`;
      return !seen.has(key) && seen.add(key);
    }),
    allowed,
  };
}
