// Pack sizes and base prices as the shops and people write them. No imports: the
// entry screen uses this file too.

export interface Pack {
  amount: number;
  unit: 'g' | 'ml' | 'piece';
  loose: boolean;
}
export interface Base {
  unit: 'g' | 'ml';
  low: number;
  high: number;
} // euros per kg or litre

const NUMBER = String.raw`\d+(?:[.,]\d+)*`;
// Between the two numbers of a range: "150-180", "150 bis 180", "500/750". Dashes are unified before.
const TO = String.raw`(?:\s*-\s*|\s+bis\s+|\s*/\s*)`;
const RANGE = String.raw`(?:(${TO})(${NUMBER}))?`;
const TIMES = String.raw`(?:(\d+)\s*[x×*]\s*)?`;
// what may stand before the size: "Ka. 20 x", "Packg. =", "4 St. =", "10 - 12 St. ="
const LEAD = String.raw`(?:(?:packg\.|ka\.|becher)\s*(?:=\s*)?|\d+(?:\s*-\s*\d+)?[\s-]*st\.?\s*=\s*)?`;
const BOX =
  '(?:pet-)?(?:großpackg\\.?|großpackung|packg\\.?|packung|pack|fl\\.|flasche|dose|becher|glas|beutel|netz|' +
  'schale|stück|tafel|riegel|tube|bund|fass|kanister|sack|roller|karton|tüte|box|eimer|kiste|rolle|spender)';
const BOXES = String.raw`(?:${BOX}(?:\s*/\s*-?${BOX})?)`;
// The whole text has to be read. A word or number that is left over may change the
// size ("4 Becher je 125 g", "6er-Pack à 0,33 l"), so then there is no answer.
const MEASURE = new RegExp(
  String.raw`^${LEAD}${TIMES}(${NUMBER})${RANGE}[\s-]*(kg|g|ml|cl|l|liter)(?:[\s-]*${BOXES})?$`,
  'iu',
);
const PIECES = new RegExp(
  String.raw`^(?:(?:packg\.|ka\.)\s*)?${TIMES}(\d+)${RANGE}[\s-]*` +
    String.raw`(er(?:[\s-]*${BOXES})?|(?:st\.?|stück)(?:[\s-]*${BOXES})?|paar)$`,
  'iu',
);
const UNITS = {
  g: ['g', 1],
  kg: ['g', 1000],
  ml: ['ml', 1],
  cl: ['ml', 10],
  l: ['ml', 1000],
  liter: ['ml', 1000],
} as const;

// With g, ml and cl a point before three digits groups thousands; with kg and l it is a decimal point.
function toNumber(text: string, unit: string): number {
  const plain = /^(g|ml|cl)$/i.test(unit) ? text.replace(/\.(?=\d{3}(?!\d))/g, '') : text;
  return Number(plain.replace(',', '.'));
}

// one kind of space, also for no-break spaces, and one kind of dash
const tidy = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .trim();

function split(text: string): { rest: string; per: boolean; example: boolean } {
  let rest = tidy(text);
  const per = /^je /i.test(rest);
  if (per) rest = rest.slice(3);
  const example = /^z\. ?b\. ?/i.exec(rest);
  if (example) rest = rest.slice(example[0].length);
  return { rest: rest.split(/ oder /i)[0]!.trim(), per, example: example !== null };
}

// The smaller size of a range counts. "1/2" is a half and not one to two.
function isRange(sign: string, first: number, second: number): boolean {
  if (!(second >= first)) return false;
  return sign.trim() !== '/' || !(Number.isInteger(first) && Number.isInteger(second) && first < 10);
}

const pack = (amount: number, unit: Pack['unit'], loose = false): Pack | null =>
  Number.isFinite(amount) && amount >= 1 ? { amount: Math.round(amount), unit, loose } : null;

// A longer pack text or base price is not read; the real ones have some 50 characters.
const MOST_TEXT = 200;

/** The pack a text states, or null. Nothing is worked out from a price here. */
export function parsePack(text: string): Pack | null {
  if (text.length > MOST_TEXT) return null;
  const { rest, per, example } = split(text);
  if (/^(kg|kg-preis)$/i.test(rest)) return pack(1000, 'g', true);
  if (per && /^100 ?g$/i.test(rest)) return pack(100, 'g', true);
  const measure = MEASURE.exec(rest);
  if (measure) {
    const [, times = '1', amount = '', sign, second = '', written = ''] = measure;
    const [unit, factor] = UNITS[written.toLowerCase() as keyof typeof UNITS];
    if (sign && !isRange(sign, toNumber(amount, written), toNumber(second, written))) return null;
    // "z. B. 500 g": every piece weighs something else
    return pack(Number(times) * toNumber(amount, written) * factor, unit, example);
  }
  const pieces = PIECES.exec(rest);
  if (pieces) {
    const [, times = '1', count = '', sign, second = '', word = ''] = pieces;
    if (sign && !isRange(sign, Number(count), Number(second))) return null;
    return pack(Number(times) * Number(count) * (/paar/i.test(word) ? 2 : 1), 'piece');
  }
  if (/^stück$/i.test(rest)) return pack(1, 'piece');
  if (/^paar$/i.test(rest)) return pack(2, 'piece');
  return null;
}

const PRICE = String.raw`(\d+(?:[.,]\d+)?)`;
// The price or range must end at a bracket or with the text: what follows it could be
// a second value in a spelling not known here.
const BASE = new RegExp(
  String.raw`(?<![\d.,])1 ?(kg|l|liter) ?= ?${PRICE}(?: ?(?:-|bis|/) ?${PRICE})? ?(?:€|eur)? ?(?=\)|\*|$)`,
  'i',
);

/** "(1 kg = 5.98)" or "(1 l = 1.20 - 1.60)", in euros. */
export function parseBase(text: string): Base | null {
  if (text.length > MOST_TEXT) return null;
  const match = BASE.exec(tidy(text));
  if (!match) return null;
  const [, unit = '', first = '', second = first] = match;
  const low = Number(first.replace(',', '.'));
  const high = Number(second.replace(',', '.'));
  if (!(low > 0 && high >= low)) return null;
  return { unit: unit.toLowerCase() === 'kg' ? 'g' : 'ml', low, high };
}

export interface PackSource {
  text: string;
  priceCents: number; // for all packCount packs
  packCount: number;
  base: Base | null; // the printed base price
  drainedGrams?: number; // the base price refers to it
}
export interface PackResult {
  pack: Pack | null;
  compared: boolean; // the printed base price could be checked
  agreed: boolean;
}

const TOLERANCE = 0.03;
// a jar or tin, also as the end of a compound: what it holds is often drained
const JAR_OR_TIN = /(?:glas|gläser|dosen?)(?![\p{L}])/iu;

/**
 * The pack of an offer: its text, helped and checked by the printed base price. For a
 * jar or tin the weight or volume of the text may be the gross one, so it counts only
 * where a base price of the same kind of unit agrees with it.
 */
export function resolvePack(source: PackSource): PackResult {
  if (source.text.length > MOST_TEXT) return { pack: null, compared: false, agreed: false };
  const result = anyPack(source);
  return JAR_OR_TIN.test(source.text) && !result.agreed ? { ...result, pack: null } : result;
}

function anyPack({ text, priceCents, packCount, base, drainedGrams }: PackSource): PackResult {
  const { rest, example } = split(text);
  let found = drainedGrams ? pack(drainedGrams, 'g') : parsePack(text);
  if (!found && base) {
    // "z. B. 1.000" has no unit: grams, if the price per kilogram says so
    if (example && base.unit === 'g' && /^\d{1,2}\.\d{3}$/.test(rest)) {
      found = pack(toNumber(rest, 'g'), 'g', true);
      if (found && !agrees(found, priceCents, packCount, base)) found = null;
      return { pack: found, compared: found !== null, agreed: found !== null };
    }
    if (/^(packung|packg\.?|becher)$/i.test(rest)) {
      const amount = (priceCents / 100 / base.high / packCount) * 1000;
      return { pack: computed(amount, base.unit), compared: false, agreed: false };
    }
  }
  if (!found || !base || found.unit !== base.unit) return { pack: found, compared: false, agreed: false };
  const agreed = agrees(found, priceCents, packCount, base);
  return { pack: agreed ? found : null, compared: true, agreed };
}

// A price per kilogram is rounded to cents, so a small pack cannot be worked out well.
function computed(amount: number, unit: Base['unit']): Pack | null {
  if (!(amount >= 20)) return null;
  return pack(amount < 50 ? Math.round(amount) : Math.round(amount / 5) * 5, unit);
}

function agrees({ amount }: Pack, priceCents: number, packCount: number, base: Base): boolean {
  const perKilo = ((priceCents / packCount / amount) * 1000) / 100;
  return perKilo >= base.low * (1 - TOLERANCE) && perKilo <= base.high * (1 + TOLERANCE);
}
