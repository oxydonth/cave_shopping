// Which packs to buy for what is needed, by price and by what the rest is worth. At most two different
// quotes together. Rules: docs/plans/WP-9.md, section 2. Whether the packs really last is decided by
// `allocate` in the end, see exact.ts.
import { diffDays } from '../domain/dates.ts';
import type { DateStr, Ingredient, PriceQuote } from '../domain/types.ts';
import { isLoose } from '../logic/packs.ts';
import { freezerSpace, isFrozenGoods } from '../logic/place.ts';
import { KEEPS_DAYS, LEFTOVER_VALUE } from './limits.ts';

/** Rounding errors must not buy another pack. */
const EPSILON = 1e-6;

/** One way to buy a food: in steps of a whole set or piece, or in any amount. */
export interface Unit {
  quote: PriceQuote;
  /** Grams of one step; 0 = any amount, then `cents` is for one gram. */
  step: number;
  cents: number;
  perGram: number;
  /** Grams of one pack; a set holds several. */
  pack: number;
  isEstimated: boolean;
}
/** What the price of a purchase depends on besides the quotes. */
export interface Goods {
  /** Days an opened pack lasts. Infinity for loose and frozen goods, for which opening means nothing. */
  span: number;
  restKeeps: boolean;
  packKeeps: boolean;
  /** Most cents that a gram left over is worth, and grams that count at most. */
  worth: number;
  cap: number;
  /** Most grams that may be bought, because of the freezer. */
  most: number;
}
/** What is needed, by the day on which it is taken out of the pack, in order. */
export interface Days {
  at: readonly number[];
  grams: readonly number[];
}
export interface Purchase {
  first: Unit;
  times: number;
  second: Unit | null;
  timesSecond: number;
  /** Food cost: the till price less what the rest is worth. Not rounded. */
  cost: number;
  till: number;
  /** Grams bought. */
  weight: number;
  packs: number;
}
export interface Cover {
  buys: { quote: PriceQuote; times: number }[];
  packs: { grams: number; count: number }[];
  cents: number;
  estimatedCents: number;
  surplusGrams: number;
}
export interface CoverOptions {
  ingredient: Ingredient;
  usualCentsPerGram: number;
  /** When the food is used; if it is less than `grams`, the rest counts for the first day. */
  uses: { date: DateStr; grams: number }[];
  freezerLeft?: number;
  /** Grams of a rest that count at most. Default: the smallest usual pack. */
  capGrams?: number;
}

const isPlain = (quote: PriceQuote): boolean => quote.basis === 'estimate';

const text = (a = '', b = ''): number => (a < b ? -1 : a > b ? 1 : 0);
/** By size, then by price; of equal ones an offer, then a known price. */
const compareQuotes = (a: PriceQuote, b: PriceQuote): number =>
  a.packGrams * a.packCount - b.packGrams * b.packCount ||
  a.packGrams - b.packGrams ||
  a.priceCents - b.priceCents ||
  text(b.basis, a.basis) ||
  text(a.offerId, b.offerId) ||
  text(b.asOf, a.asOf) ||
  Number(a.organic) - Number(b.organic);

/** The ways to buy, the cheapest of each size, in an order that does not depend on that of the quotes. */
export function unitsOf(
  quotes: readonly PriceQuote[],
  ingredient?: Ingredient,
  isEstimated: (quote: PriceQuote) => boolean = isPlain,
): Unit[] {
  const usable = [...quotes]
    .filter(
      ({ packGrams, packCount, priceCents }) =>
        packGrams > 0 && packCount >= 1 && priceCents > 0 && priceCents < Infinity,
    )
    .sort(compareQuotes);
  const piece = ingredient?.gramsPerPiece ?? 0;
  const units: Unit[] = [];
  for (const quote of usable) {
    const { packGrams, packCount, priceCents, loose } = quote;
    const grams = packGrams * packCount;
    const perGram = priceCents / grams;
    const more = { quote, perGram, isEstimated: isEstimated(quote) };
    if (loose) {
      const unit = { ...more, step: piece, cents: piece > 0 ? perGram * piece : perGram, pack: piece };
      const other = units.findIndex((one) => one.quote.loose);
      if (other < 0) units.push(unit);
      else if (perGram < units[other]!.perGram) units[other] = unit;
      continue;
    }
    if (!units.some((one) => !one.quote.loose && one.pack === packGrams && one.step === grams))
      units.push({ ...more, step: grams, cents: priceCents, pack: packGrams });
  }
  return units;
}

export function goodsOf(ingredient: Ingredient, usual: number, cap: number, freezerLeft = Infinity): Goods {
  const { opened, closed } = ingredient.keepsDays;
  const isFrozen = isFrozenGoods(ingredient);
  // A pack does not last longer once it is open, whatever the data says.
  const packKeeps = Math.max(closed, opened) >= KEEPS_DAYS;
  return {
    span: isFrozen || isLoose(ingredient) ? Infinity : opened,
    restKeeps: isLoose(ingredient) ? packKeeps : opened >= KEEPS_DAYS,
    packKeeps,
    worth: usual > 0 ? LEFTOVER_VALUE * usual : 0,
    cap,
    most: isFrozen ? freezerLeft / freezerSpace(ingredient, 1) + EPSILON : Infinity,
  };
}

// ---------------------------------------------------------------- what the rest is worth

const stepsFor = (grams: number, step: number): number => Math.max(0, Math.ceil((grams - EPSILON) / step));

/** Grams of whole packs among the rest, if the large ones are opened first. */
function unopened(a: Unit, countA: number, b: Unit | null, countB: number, rest: number): number {
  const isSwapped = b !== null && b.pack < a.pack;
  const small = isSwapped ? b : a;
  const large = isSwapped ? a : b;
  const packsSmall = Math.min(isSwapped ? countB : countA, Math.floor((rest + EPSILON) / small.pack));
  const grams = packsSmall * small.pack;
  if (!large || packsSmall < (isSwapped ? countB : countA)) return grams;
  const packsLarge = Math.min(isSwapped ? countA : countB, Math.floor((rest - grams + EPSILON) / large.pack));
  return grams + packsLarge * large.pack;
}
const packsIn = (unit: Unit, times: number): number =>
  unit.quote.loose ? (times > 0 ? 1 : 0) : times * unit.quote.packCount;

function kept(goods: Goods, a: Unit, timesA: number, b: Unit | null, timesB: number, rest: number): number {
  if (rest <= EPSILON || !goods.packKeeps) return 0;
  if (goods.restKeeps) return rest;
  if (a.quote.loose || b?.quote.loose) return 0;
  return unopened(a, packsIn(a, timesA), b, b ? packsIn(b, timesB) : 0, rest);
}
const valueOf = (goods: Goods, grams: number, a: Unit, b: Unit | null): number =>
  Math.min(goods.worth, a.perGram, b ? b.perGram : Infinity) * Math.min(goods.cap, grams);

function purchase(
  goods: Goods,
  a: Unit,
  timesA: number,
  b: Unit | null,
  timesB: number,
  needed: number,
  keptGrams = -1,
): Purchase {
  const weightA = a.step > 0 ? a.step * timesA : timesA;
  const weightB = b ? (b.step > 0 ? b.step * timesB : timesB) : 0;
  const weight = weightA + weightB;
  const till = a.cents * timesA + (b ? b.cents * timesB : 0);
  const left = keptGrams >= 0 ? keptGrams : kept(goods, a, timesA, b, timesB, weight - needed);
  return {
    first: a,
    times: timesA,
    second: b,
    timesSecond: timesB,
    cost: till - valueOf(goods, left, a, b),
    till,
    weight,
    packs: packsIn(a, timesA) + (b ? packsIn(b, timesB) : 0),
  };
}

/** Lowest food cost, then lowest till, then fewest packs. */
const isBetter = (a: Purchase, b: Purchase | null): boolean => {
  if (!b) return true;
  const byCost = a.cost - b.cost;
  if (Math.abs(byCost) > EPSILON) return byCost < 0;
  const byTill = a.till - b.till;
  if (Math.abs(byTill) > EPSILON) return byTill < 0;
  return a.packs < b.packs;
};

// ---------------------------------------------------------------- all needed while one pack is open

/**
 * The best purchase for an amount. Only sets of which none could be left out: a rest is never worth
 * more than it cost, so one more never pays.
 */
export function bestFor(units: readonly Unit[], goods: Goods, grams: number): Purchase | null {
  let best: Purchase | null = null;
  const consider = (found: Purchase) => {
    if (found.weight <= goods.most && isBetter(found, best)) best = found;
  };
  for (let i = 0; i < units.length; i++) {
    const a = units[i]!;
    if (a.step === 0) {
      consider(purchase(goods, a, grams, null, 0, grams));
      continue;
    }
    const alone = Math.max(1, stepsFor(grams, a.step));
    consider(purchase(goods, a, alone, null, 0, grams));
    for (let j = 0; j < units.length; j++) {
      const b = units[j]!;
      // In any amount the second one only fills up; other pairs are looked at once.
      if (j === i || (b.step > 0 && j < i)) continue;
      for (let times = 1; times < alone; times++) {
        const rest = grams - times * a.step;
        consider(purchase(goods, a, times, b, b.step === 0 ? rest : stepsFor(rest, b.step), grams));
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------- packs that are opened one after another

/**
 * Opens `firstCount` packs of one size, then those of the other; what is left of one is gone `span` days
 * after its first use. Returns the grams of packs that were never opened, or -1 if the packs are not
 * enough. `short`, if given, takes what could not be served.
 */
function play(
  { at, grams }: Days,
  span: number,
  first: number,
  firstCount: number,
  second: number,
  secondCount: number,
  short?: number[],
): number {
  let firstLeft = firstCount;
  let secondLeft = secondCount;
  let rest = 0;
  let openedOn = 0;
  let isShort = false;
  for (let n = 0; n < at.length; n++) {
    let missing = grams[n]!;
    if (rest > 0 && at[n]! - openedOn > span) rest = 0;
    while (missing > EPSILON) {
      if (rest <= EPSILON) {
        if (firstLeft > 0) {
          firstLeft--;
          rest = first;
        } else if (secondLeft > 0) {
          secondLeft--;
          rest = second;
        } else break;
        openedOn = at[n]!;
      }
      const taken = rest < missing ? rest : missing;
      rest -= taken;
      missing -= taken;
    }
    if (missing > EPSILON) {
      if (!short) return -1;
      short[n] = missing;
      isShort = true;
    }
  }
  return isShort ? -1 : firstLeft * first + secondLeft * second;
}
/** Largest packs first; if that fails, smallest first. */
function playBoth(days: Days, span: number, a: Unit, countA: number, b: Unit, countB: number): number {
  const [large, many, small, few] = a.pack >= b.pack ? [a, countA, b, countB] : [b, countB, a, countA];
  const closed = play(days, span, large.pack, many, small.pack, few);
  return closed >= 0 ? closed : play(days, span, small.pack, few, large.pack, many);
}
/** How many packs of one size are opened in all. */
function countOpened({ at, grams }: Days, span: number, size: number): number {
  let count = 0;
  let rest = 0;
  let openedOn = 0;
  for (let n = 0; n < at.length; n++) {
    let missing = grams[n]!;
    if (missing <= EPSILON) continue;
    if (rest > 0 && at[n]! - openedOn > span) rest = 0;
    if (rest >= missing - EPSILON && rest > EPSILON) {
      rest -= missing;
      continue;
    }
    if (rest > EPSILON) missing -= rest;
    const more = stepsFor(missing, size);
    count += more;
    rest = more * size - missing;
    openedOn = at[n]!;
  }
  return count;
}

/** Goods by weight for a food that does not last once it is opened: a portion for every `span` days. */
function portions(at: readonly number[], grams: readonly number[], span: number): number[] {
  const all: number[] = [];
  let begun: number | null = null;
  grams.forEach((amount, n) => {
    if (amount <= EPSILON) return;
    if (begun === null || at[n]! - begun > span) {
      begun = at[n]!;
      all.push(0);
    }
    all[all.length - 1]! += amount;
  });
  return all;
}
const looseTimes = (unit: Unit, all: readonly number[]): number =>
  all.reduce((sum, grams) => sum + (unit.step > 0 ? stepsFor(grams, unit.step) : grams), 0);

const sum = (all: readonly number[]): number => all.reduce((total, one) => total + one, 0);

/** The best purchase for needs on several days. */
export function bestThrough(units: readonly Unit[], goods: Goods, days: Days): Purchase | null {
  const { span } = goods;
  const needed = sum(days.grams);
  if (days.at.length === 0 || days.at.at(-1)! - days.at[0]! <= span) return bestFor(units, goods, needed);
  let best: Purchase | null = null;
  const consider = (found: Purchase) => {
    if (found.weight <= goods.most && isBetter(found, best)) best = found;
  };
  /** Whether it is dearer whatever its rest is worth. */
  const isTooDear = (till: number, a: Unit, b: Unit): boolean =>
    best !== null && till - valueOf(goods, goods.cap, a, b) > best.cost + EPSILON;
  const closedOf = (closed: number) => (goods.packKeeps ? closed : 0);
  const alone = units.map((a) => {
    if (a.quote.loose) {
      consider(purchase(goods, a, looseTimes(a, portions(days.at, days.grams, span)), null, 0, needed, 0));
      return 0;
    }
    const { packCount } = a.quote;
    const opened = countOpened(days, span, a.pack);
    const times = Math.max(1, Math.ceil(opened / packCount));
    consider(purchase(goods, a, times, null, 0, needed, closedOf((times * packCount - opened) * a.pack)));
    return times;
  });
  for (let i = 0; i < units.length; i++) {
    const a = units[i]!;
    if (a.quote.loose) continue;
    const { packCount } = a.quote;
    for (let j = 0; j < units.length; j++) {
      const b = units[j]!;
      if (j === i || (!b.quote.loose && j < i)) continue;
      const mostB = b.quote.loose ? 0 : stepsFor(needed, b.step) + days.at.length;
      for (let times = 1; times < alone[i]!; times++) {
        if (isTooDear(times * a.cents, a, b)) break;
        if (b.quote.loose) {
          const short = days.at.map(() => 0);
          play(days, span, a.pack, times * packCount, 0, 0, short);
          const more = looseTimes(b, portions(days.at, short, span));
          consider(purchase(goods, a, times, b, more, needed, 0));
          continue;
        }
        for (let more = Math.max(1, stepsFor(needed - times * a.step, b.step)); more <= mostB; more++) {
          if (isTooDear(times * a.cents + more * b.cents, a, b)) break;
          const closed = playBoth(days, span, a, times * packCount, b, more * b.quote.packCount);
          if (closed < 0) continue;
          consider(purchase(goods, a, times, b, more, needed, closedOf(closed)));
          break;
        }
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------- the table for the search

/** `bestFor` for every amount up to `most`, as straight pieces: cost = base + slope × grams. */
export interface Table {
  most: number;
  ends: number[];
  base: number[];
  slope: number[];
  /** Grams bought; -1 = just what is needed. */
  weight: number[];
}
interface Line {
  base: number;
  slope: number;
  weight: number;
}
/** One combination of sets and the amounts for which it can be the right one. */
interface Combination {
  a: Unit;
  times: number;
  b: Unit | null;
  more: number;
  from: number;
  to: number;
}

const ENVELOPE_DEPTH = 12;

export function tableFor(units: readonly Unit[], goods: Goods, most: number): Table | null {
  const combinations: Combination[] = [];
  const add = (a: Unit, times: number, b: Unit | null, more: number): void => {
    // What is sold in any amount fills up, however much is needed.
    if (b?.step === 0 || a.step === 0) {
      combinations.push({ a, times, b, more, from: a.step * times, to: Infinity });
      return;
    }
    const to = a.step * times + (b ? b.step * more : 0);
    if (to > goods.most) return;
    combinations.push({ a, times, b, more, from: to - Math.min(a.step, b?.step ?? Infinity), to });
  };
  units.forEach((a, i) => {
    if (a.step === 0) return add(a, 0, null, 0);
    for (let times = 1; (times - 1) * a.step < most; times++) {
      add(a, times, null, 0);
      units.forEach((b, j) => {
        if (j === i || (b.step > 0 && j < i)) return;
        if (b.step === 0) return add(a, times, b, 0);
        const smaller = Math.min(a.step, b.step);
        for (let more = 1; times * a.step + more * b.step - smaller < most; more++) add(a, times, b, more);
      });
    }
  });
  if (combinations.length === 0) return null;

  const cuts = new Set<number>([most]);
  const cut = (grams: number) => {
    if (grams > EPSILON && grams < most) cuts.add(grams);
  };
  for (const { a, times, b, more, from, to } of combinations) {
    cut(from);
    if (to === Infinity) continue;
    cut(to);
    cut(to - goods.cap);
    if (goods.restKeeps || !goods.packKeeps) continue;
    const packs = [
      ...Array.from({ length: packsIn(a, times) }, () => a.pack),
      ...(b ? Array.from({ length: packsIn(b, more) }, () => b.pack) : []),
    ].sort((x, y) => x - y);
    let left = to;
    for (const pack of packs) {
      left -= pack;
      if (left <= from) break;
      cut(left);
    }
  }

  const costAt = ({ a, times, b, more, to }: Combination, grams: number): number =>
    to === Infinity
      ? a.step === 0
        ? a.cents * grams
        : a.cents * times + b!.cents * (grams - a.step * times)
      : purchase(goods, a, times, b, more, grams).cost;

  const table: Table = { most, ends: [], base: [], slope: [], weight: [] };
  const emit = (end: number, line: Line): void => {
    const last = table.ends.length - 1;
    const isSame = (one: readonly number[], value: number) => one[last] === value;
    if (
      isSame(table.base, line.base) &&
      isSame(table.slope, line.slope) &&
      isSame(table.weight, line.weight)
    ) {
      table.ends[last] = end;
      return;
    }
    table.ends.push(end);
    table.base.push(line.base);
    table.slope.push(line.slope);
    table.weight.push(line.weight);
  };
  const lowestAt = (lines: readonly Line[], grams: number, slopeSign: number): Line => {
    let best = lines[0]!;
    for (const line of lines) {
      const by = line.base + line.slope * grams - (best.base + best.slope * grams);
      if (by < -EPSILON || (by <= EPSILON && slopeSign * (line.slope - best.slope) < 0)) best = line;
    }
    return best;
  };
  const envelope = (lines: readonly Line[], from: number, to: number, depth: number): void => {
    const first = lowestAt(lines, from, 1);
    const last = lowestAt(lines, to, -1);
    const crossing = (last.base - first.base) / (first.slope - last.slope);
    if (first === last || depth === 0 || !(crossing > from + EPSILON && crossing < to - EPSILON)) {
      emit(to, first === last ? first : lowestAt(lines, (from + to) / 2, 1));
      return;
    }
    envelope(lines, from, crossing, depth - 1);
    envelope(lines, crossing, to, depth - 1);
  };

  let from = 0;
  for (const to of [...cuts].sort((x, y) => x - y)) {
    if (to - from <= EPSILON) continue;
    const middle = (from + to) / 2;
    const lines: Line[] = [];
    for (const one of combinations) {
      if (one.from > from + EPSILON || one.to < to - EPSILON) continue;
      const end = costAt(one, to);
      const slope = (end - costAt(one, middle)) / (to - middle);
      lines.push({ base: end - slope * to, slope, weight: one.to === Infinity ? -1 : one.to });
    }
    // Nothing is small enough for the freezer from here on.
    if (lines.length === 0) break;
    envelope(lines, from, to, ENVELOPE_DEPTH);
    from = to;
  }
  return table.ends.length > 0 ? table : null;
}

/** The piece of the table for an amount, or -1 if it does not reach so far. */
export function pieceAt({ ends }: Table, grams: number): number {
  let low = 0;
  let high = ends.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (ends[middle]! < grams - EPSILON) low = middle + 1;
    else high = middle;
  }
  return low < ends.length ? low : -1;
}

// ---------------------------------------------------------------- as a line of the list

/** The purchase with whole cents, as it stands on the list. */
export function coverOf(bought: Purchase, goods: Goods, days: Days): Cover {
  const counts = new Map<number, number>();
  const add = (grams: number, count: number) => counts.set(grams, (counts.get(grams) ?? 0) + count);
  const { first, times, second, timesSecond } = bought;
  const buys: Cover['buys'] = [];
  let cents = 0;
  let estimatedCents = 0;
  const pay = (unit: Unit, amount: number, paid: number) => {
    buys.push({ quote: unit.quote, times: amount });
    cents += paid;
    if (unit.isEstimated) estimatedCents += paid;
  };
  for (const [unit, amount] of [
    [first, times],
    [second, timesSecond],
  ] as const) {
    if (!unit || amount <= 0) continue;
    if (!unit.quote.loose) {
      add(unit.pack, amount * unit.quote.packCount);
      pay(unit, amount, amount * unit.quote.priceCents);
      continue;
    }
    let { grams } = days;
    if (unit === second) {
      const short = days.at.map(() => 0);
      play(days, goods.span, first.pack, times * first.quote.packCount, 0, 0, short);
      grams = short;
    }
    let weight = 0;
    for (const portion of portions(days.at, grams, goods.span)) {
      const whole = unit.step > 0 ? stepsFor(portion, unit.step) * unit.step : Math.ceil(portion - EPSILON);
      weight += whole;
      add(whole, 1);
    }
    pay(unit, weight / unit.quote.packGrams, Math.round(unit.perGram * weight));
  }
  const packs = [...counts].map(([grams, count]) => ({ grams, count })).sort((a, b) => b.grams - a.grams);
  const weight = packs.reduce((total, pack) => total + pack.grams * pack.count, 0);
  return { buys, packs, cents, estimatedCents, surplusGrams: weight - sum(days.grams) };
}

/**
 * The packs of one food in one shop. Without `opts` the lowest price at the till, then the fewest packs;
 * with it also what is left over counts, that an opened pack does not last, and the freezer. Null if there
 * is no quote, or if nothing fits the freezer.
 */
export function coverWithQuotes(quotes: PriceQuote[], grams: number, opts?: CoverOptions): Cover | null {
  if (!(grams > EPSILON)) return { buys: [], packs: [], cents: 0, estimatedCents: 0, surplusGrams: 0 };
  if (!opts) {
    const goods = { span: Infinity, restKeeps: false, packKeeps: false, worth: 0, cap: 0, most: Infinity };
    const days = { at: [0], grams: [grams] };
    const found = bestFor(unitsOf(quotes), goods, grams);
    return found && coverOf(found, goods, days);
  }
  const { ingredient, usualCentsPerGram, uses, freezerLeft } = opts;
  const smallest = Math.min(...ingredient.packs.map((pack) => pack.grams).filter((size) => size > 0));
  const cap = opts.capGrams ?? (smallest < Infinity ? smallest : 0);
  const goods = goodsOf(ingredient, usualCentsPerGram, cap, freezerLeft);
  const days = daysOf(uses, grams);
  const found = bestThrough(unitsOf(quotes, ingredient), goods, days);
  return found && coverOf(found, goods, days);
}

/** The uses by day, counted from the first one. */
export function daysOf(uses: readonly { date: DateStr; grams: number }[], grams: number): Days {
  const sorted = [...uses].filter((use) => use.grams > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
  const at: number[] = [];
  const amounts: number[] = [];
  for (const use of sorted) {
    const day = diffDays(sorted[0]!.date, use.date);
    if (at.at(-1) === day) amounts[amounts.length - 1]! += use.grams;
    else {
      at.push(day);
      amounts.push(use.grams);
    }
  }
  const extra = grams - sum(amounts);
  if (at.length === 0) return { at: [0], grams: [grams] };
  if (extra > EPSILON) amounts[0]! += extra;
  return { at, grams: amounts };
}
