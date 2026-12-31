// Digits and number input: Latin, Persian and Arabic. No imports, so that pure
// packages, workers and plain Node can use it.

export type NumberKind = 'integer' | 'decimal';

const EASTERN_DIGITS = /[۰-۹٠-٩]/g;
// Spaces and the invisible marks that steer text direction.
const IGNORED = /[\s\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
// Whole thousands: "1.500", "12,000,000". One kind of mark per number.
const GROUPED = /^[1-9]\d{0,2}([.,٬])\d{3}(?:\1\d{3})*$/;
const DIGITS = /^\d+$/;

/** Persian digits start at U+06F0, Arabic ones at U+0660: the low four bits are the value. */
const latin = (s: string) => s.replace(EASTERN_DIGITS, (d) => String(d.charCodeAt(0) & 0xf));

/** For searches and quick-entry lines. Number fields pass the raw text to `parseNumber`. */
export function normalizeDigits(s: string): string {
  return latin(s)
    .replace(/٫/g, '.')
    .replace(/(?<=\d)٬(?=\d{3}(?!\d))/g, '');
}

type Reading = { value: number; places: number } | { ambiguous: [grouped: number, decimal: number] } | null;

function number(whole: string, fraction = ''): Reading {
  const value = Number(`${whole.replace(/[.,٬]/g, '')}.${fraction}`);
  return Number.isFinite(value) ? { value, places: fraction.length } : null;
}

const integer = (s: string): Reading => (DIGITS.test(s) || GROUPED.test(s) ? number(s) : null);

/** `s` split at its decimal mark: thousands before it, plain digits after it. */
function split(s: string, mark: string): Reading {
  const [whole = '', fraction = '', ...more] = s.split(mark);
  if (more.length || !DIGITS.test(fraction) || whole.includes(mark)) return null;
  return DIGITS.test(whole) || GROUPED.test(whole) ? number(whole, fraction) : null;
}

function decimal(s: string): Reading {
  if (s.includes('٫')) return split(s, '٫');
  const marks = s.match(/[.,]/g) ?? [];
  const last = marks.at(-1);
  // The Arabic thousands mark only groups, so a dot or comma beside it is decimal.
  if (s.includes('٬') || new Set(marks).size > 1) return last ? split(s, last) : integer(s);
  if (marks.length !== 1) return integer(s);
  const [whole = '', fraction = ''] = s.split(last!);
  const reading = split(s, last!);
  // "1.500" is 1500 to one person and 1.5 to another.
  if (reading && fraction.length === 3 && /^[1-9]\d{0,2}$/.test(whole)) {
    return { ambiguous: [Number(whole + fraction), Number(`${whole}.${fraction}`)] };
  }
  return reading;
}

function read(s: string, kind: NumberKind): Reading {
  const text = latin(s.replace(IGNORED, '')).replace(/−/g, '-');
  const sign = text.startsWith('-') ? -1 : 1;
  const rest = sign < 0 ? text.slice(1) : text;
  const reading = kind === 'integer' ? integer(rest) : decimal(rest);
  if (!reading) return null;
  // `|| 0` turns -0 into 0.
  if ('value' in reading) return { ...reading, value: sign * reading.value || 0 };
  const [grouped, fraction] = reading.ambiguous;
  return { ambiguous: [sign * grouped, sign * fraction] };
}

/** `null` for anything that is not clearly a number; see `ambiguity`. */
export function parseNumber(s: string, kind: NumberKind): number | null {
  const reading = read(s, kind);
  return reading && 'value' in reading ? reading.value : null;
}

/** The two readings of a text such as "1.500", so that the field can ask. */
export function ambiguity(s: string): [grouped: number, decimal: number] | null {
  const reading = read(s, 'decimal');
  return reading && 'ambiguous' in reading ? reading.ambiguous : null;
}

/** An amount of money in whole cents; at most two places. */
export function parseCents(s: string): number | null {
  const reading = read(s, 'decimal');
  if (!reading || !('value' in reading) || reading.places > 2) return null;
  const cents = Math.round(reading.value * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}
