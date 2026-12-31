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
const RANGE = String.raw`(?:\s*-\s*${NUMBER})?`; // "150 - 180 g": the smaller size counts
const MEASURE = new RegExp(
  String.raw`(?:(\d+)\s*x\s*)?(${NUMBER})${RANGE}[\s-]*(kg|g|ml|cl|l|liter)(?![\p{L}])`,
  'iu',
);
const PIECES = new RegExp(
  String.raw`(?:(\d+)\s*x\s*)?(\d+)${RANGE}[\s-]*(er(?=-)|st(?![\p{L}])|stück|paar(?![\p{L}]))`,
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

function split(text: string): { rest: string; per: boolean; example: boolean } {
  let rest = text.replace(/\s+/g, ' ').trim();
  const per = /^je /i.test(rest);
  if (per) rest = rest.slice(3);
  const example = /^z\. ?b\. ?/i.exec(rest);
  if (example) rest = rest.slice(example[0].length);
  return { rest: rest.split(/ oder /i)[0]!.trim(), per, example: example !== null };
}

const pack = (amount: number, unit: Pack['unit'], loose = false): Pack | null =>
  Number.isFinite(amount) && amount >= 1 ? { amount: Math.round(amount), unit, loose } : null;

/** The pack a text states, or null. Nothing is worked out from a price here. */
export function parsePack(text: string): Pack | null {
  const { rest, per, example } = split(text);
  if (/^(kg|kg-preis)$/i.test(rest)) return pack(1000, 'g', true);
  if (per && /^100 ?g$/i.test(rest)) return pack(100, 'g', true);
  const measure = MEASURE.exec(rest);
  if (measure) {
    const [, times = '1', amount = '', written = ''] = measure;
    const [unit, factor] = UNITS[written.toLowerCase() as keyof typeof UNITS];
    // "z. B. 500 g": every piece weighs something else
    return pack(Number(times) * toNumber(amount, written) * factor, unit, example);
  }
  const pieces = PIECES.exec(rest);
  if (pieces) {
    const [, times = '1', count = '', word = ''] = pieces;
    return pack(Number(times) * Number(count) * (/paar/i.test(word) ? 2 : 1), 'piece');
  }
  if (/^stück$/i.test(rest)) return pack(1, 'piece');
  if (/^paar$/i.test(rest)) return pack(2, 'piece');
  return null;
}

/** "(1 kg = 5.98)" or "(1 l = 1.20 - 1.60)", in euros. */
export function parseBase(text: string): Base | null {
  const match = /(?<![\d.,])1 ?(kg|l|liter) ?= ?(\d+(?:[.,]\d+)?)(?: ?- ?(\d+(?:[.,]\d+)?))?/i.exec(text);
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

/** The pack of an offer: its text, helped and checked by the printed base price. */
export function resolvePack({ text, priceCents, packCount, base, drainedGrams }: PackSource): PackResult {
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
      return { pack: pack(Math.round(amount / 5) * 5, base.unit), compared: false, agreed: false };
    }
  }
  if (!found || !base || found.unit !== base.unit) return { pack: found, compared: false, agreed: false };
  const agreed = agrees(found, priceCents, packCount, base);
  return { pack: agreed ? found : null, compared: true, agreed };
}

function agrees({ amount }: Pack, priceCents: number, packCount: number, base: Base): boolean {
  const perKilo = ((priceCents / packCount / amount) * 1000) / 100;
  return perKilo >= base.low * (1 - TOLERANCE) && perKilo <= base.high * (1 + TOLERANCE);
}
