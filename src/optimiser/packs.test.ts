// privacy: sample-data
import { describe, expect, it } from 'vitest';
import { rng } from '../domain/random.ts';
import type { Ingredient, PriceQuote } from '../domain/types.ts';
import { addDays } from '../domain/dates.ts';
import { food } from '../logic/test/mini.ts';
import {
  bestFor,
  bestThrough,
  coverWithQuotes,
  goodsOf,
  pieceAt,
  tableFor,
  unitsOf,
  type Days,
  type Goods,
  type Unit,
} from './packs.ts';

const DAY = '2027-01-09';
const quote = (packGrams: number, priceCents: number, more: Partial<PriceQuote> = {}): PriceQuote => ({
  ingredientId: 'milk',
  chain: 'shop-a',
  packGrams,
  packCount: 1,
  loose: false,
  priceCents,
  basis: 'known',
  asOf: DAY,
  organic: false,
  ...more,
});
const milk = food('milk', 'dairy', [50, 3], [8, 4], [1000]);
const rice = food('rice', 'grains', [350, 7], [700, 300], [500, 1000]);
const spinach = food('spinach', 'frozen', [25, 3], [180, 90], [450, 750]);
const onion = food('onion', 'produce', [30, 1], [30, 7], [], {
  gramsPerPiece: 100,
  packs: [{ grams: 100, label: 'lose' }],
});
const uses = (...all: [day: number, grams: number][]) =>
  all.map(([day, grams]) => ({ date: addDays(DAY, day), grams }));

describe('coverWithQuotes at the till', () => {
  it('takes whole packs, the cheapest mixture, then the fewest packs', () => {
    const cover = coverWithQuotes([quote(500, 120), quote(1000, 200)], 1300)!;
    expect(cover.packs).toEqual([
      { grams: 1000, count: 1 },
      { grams: 500, count: 1 },
    ]);
    expect(cover.cents).toBe(320);
    expect(cover.surplusGrams).toBeCloseTo(200);
    expect(coverWithQuotes([quote(500, 100), quote(1000, 200)], 900)!.packs).toEqual([
      { grams: 1000, count: 1 },
    ]);
  });
  it('buys a multi-buy offer only in whole sets', () => {
    const three = quote(500, 300, { packCount: 3, basis: 'offer', offerId: 'three' });
    const two = coverWithQuotes([three, quote(500, 140)], 1000)!;
    expect(two.cents).toBe(280);
    expect(two.buys).toEqual([{ quote: quote(500, 140), times: 2 }]);
    const cover = coverWithQuotes([three, quote(500, 160)], 1000)!;
    expect(cover.cents).toBe(300);
    expect(cover.buys).toEqual([{ quote: three, times: 1 }]);
    expect(cover.packs).toEqual([{ grams: 500, count: 3 }]);
    expect(coverWithQuotes([three, quote(500, 140)], 1900)!.cents).toBe(440);
  });
  it('weighs loose goods, and whole pieces if the food comes in pieces', () => {
    const loose = quote(1000, 199, { loose: true });
    const byWeight = coverWithQuotes([loose], 312.4)!;
    expect(byWeight.packs).toEqual([{ grams: 313, count: 1 }]);
    expect(byWeight.cents).toBe(62);
    const pieces = coverWithQuotes([loose], 312.4, {
      ingredient: onion,
      usualCentsPerGram: 0.199,
      uses: uses([1, 312.4]),
    })!;
    expect(pieces.packs).toEqual([{ grams: 400, count: 1 }]);
    expect(pieces.cents).toBe(80);
    expect(pieces.buys[0]!.times).toBeCloseTo(0.4);
  });
  it('names the cents that are only estimated', () => {
    const cover = coverWithQuotes([quote(500, 100), quote(1000, 150, { basis: 'estimate' })], 1500)!;
    expect(cover.cents).toBe(250);
    expect(cover.estimatedCents).toBe(150);
  });
  it('has no answer without a usable quote, and needs nothing for nothing', () => {
    expect(coverWithQuotes([], 100)).toBeNull();
    expect(coverWithQuotes([quote(500, 0), quote(0, 100)], 100)).toBeNull();
    expect(coverWithQuotes([quote(500, 100)], 0)!.cents).toBe(0);
  });
});

describe('coverWithQuotes for a week', () => {
  const week = (ingredient: Ingredient, all: [number, number][], usualCentsPerGram: number) => ({
    ingredient,
    usualCentsPerGram,
    uses: uses(...all),
  });
  it('needs two packs of milk for the first and the last day, and one for two days in a row', () => {
    const litre = [quote(1000, 120)];
    expect(
      coverWithQuotes(
        litre,
        400,
        week(
          milk,
          [
            [1, 200],
            [7, 200],
          ],
          0.12,
        ),
      )!.cents,
    ).toBe(240);
    expect(
      coverWithQuotes(
        litre,
        400,
        week(
          milk,
          [
            [1, 200],
            [5, 200],
          ],
          0.12,
        ),
      )!.cents,
    ).toBe(120);
  });
  it('prefers the larger pack only if the rest keeps', () => {
    const quotes = [quote(500, 200), quote(1000, 300)];
    expect(coverWithQuotes(quotes, 400, week(rice, [[1, 400]], 0.4))!.cents).toBe(300);
    expect(coverWithQuotes(quotes, 400, week(milk, [[1, 400]], 0.4))!.cents).toBe(200);
  });
  it('buys a portion for each time if a food sold by weight does not last once opened', () => {
    const mince = food('mince', 'meat', [200, 20], [6, 1], [400], { rawAnimal: true });
    const cover = coverWithQuotes(
      [quote(1000, 900, { loose: true })],
      700,
      week(
        mince,
        [
          [1, 300],
          [4, 400],
        ],
        0.9,
      ),
    )!;
    expect(cover.packs).toEqual([
      { grams: 400, count: 1 },
      { grams: 300, count: 1 },
    ]);
    expect(cover.cents).toBe(630);
  });
  it('leaves out what does not fit the freezer', () => {
    const quotes = [quote(450, 199), quote(750, 150, { basis: 'offer', offerId: 'half' })];
    const at = (freezerLeft: number) =>
      coverWithQuotes(quotes, 300, { ...week(spinach, [[3, 300]], 0.44), freezerLeft });
    // 750 g of frozen vegetables take the room of 1,125 g.
    expect(at(1000)!.packs).toEqual([{ grams: 450, count: 1 }]);
    expect(at(1125)!.packs).toEqual([{ grams: 750, count: 1 }]);
    expect(at(500)).toBeNull();
  });
});

// ---------------------------------------------------------------- against trying everything

interface Case {
  units: Unit[];
  goods: Goods;
  days: Days;
}
const SIZES = [250, 300, 400, 500, 750, 1000];
function randomCase(seed: number, isLong: boolean): Case {
  const random = rng(seed);
  const pick = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
  const opened = isLong ? pick([1, 2, 3, 4]) : pick([3, 4, 12, 30]);
  const ingredient = food(
    'food',
    pick(['dairy', 'grains', 'frozen'] as const),
    [100, 5],
    [pick([8, 14, 30]), opened],
    [500],
  );
  const quotes = Array.from({ length: 1 + Math.floor(random() * 3) }, () => {
    const packGrams = pick(SIZES);
    const packCount = random() < 0.2 ? 2 : 1;
    const isLoose = random() < 0.15;
    return quote(isLoose ? 1000 : packGrams, 0, {
      packCount: isLoose ? 1 : packCount,
      loose: isLoose,
      priceCents: Math.round((isLoose ? 1000 : packGrams * packCount) * (0.2 + 0.4 * random())) + 20,
    });
  });
  const at = [1, 2, 3, 4, 5, 6, 7].filter(() => random() < (isLong ? 0.5 : 0.3)).slice(0, 4);
  if (at.length === 0) at.push(3);
  const days = { at, grams: at.map(() => 20 + Math.round(random() * 400)) };
  const goods = goodsOf(ingredient, 0.3 + 0.2 * random(), pick([250, 500, 1000]));
  return { units: unitsOf(quotes, ingredient), goods, days };
}

/** Sets of one size that are tried; enough for all that `randomCase` needs. */
const MOST = 8;
/** The cheapest of all purchases of at most two quotes, whatever pack is opened next. */
function everything({ units, goods, days }: Case): number {
  const total = days.grams.reduce((sum, grams) => sum + grams, 0);
  const sets = units.filter((unit) => !unit.quote.loose);
  let best = Infinity;
  /** Most grams of packs left closed, or -1 if it is not enough. */
  const serve = (small: number, few: number, large: number, many: number): number => {
    const go = (day: number, missing: number, rest: number, begun: number, a: number, b: number): number => {
      if (day === days.at.length) return a * small + b * large;
      if (rest > 0 && days.at[day]! - begun > goods.span) return go(day, missing, 0, 0, a, b);
      const taken = Math.min(rest, missing);
      if (missing - taken <= 1e-6) return go(day + 1, days.grams[day + 1] ?? 0, rest - taken, begun, a, b);
      const open = days.at[day]!;
      return Math.max(
        a > 0 ? go(day, missing - taken, small, open, a - 1, b) : -1,
        b > 0 ? go(day, missing - taken, large, open, a, b - 1) : -1,
      );
    };
    return go(0, days.grams[0]!, 0, 0, few, many);
  };
  for (let i = 0; i < sets.length; i++)
    for (let j = i; j < sets.length; j++)
      for (let few = 0; few <= MOST; few++)
        for (let many = i === j ? 0 : 1; many <= (i === j ? 0 : MOST); many++) {
          const [a, b] = [sets[i]!, sets[j]!];
          const weight = few * a.step + many * b.step;
          if (few + many === 0 || weight < total - 1e-6) continue;
          const closed = serve(a.pack, few * a.quote.packCount, b.pack, many * b.quote.packCount);
          if (closed < 0) continue;
          const left = goods.restKeeps ? weight - total : goods.packKeeps ? closed : 0;
          const used = [...(few ? [a.perGram] : []), ...(many ? [b.perGram] : [])];
          const worth = Math.min(goods.worth, ...used) * Math.min(goods.cap, left);
          best = Math.min(best, few * a.cents + many * b.cents - worth);
        }
  return best;
}

describe('the choice of packs', () => {
  it('equals trying everything if all is used while one pack is open', () => {
    let compared = 0;
    let dearer = 0;
    for (let seed = 1; seed <= 900; seed++) {
      const one = randomCase(seed, false);
      if (one.days.at.at(-1)! - one.days.at[0]! > one.goods.span) continue;
      if (one.units.some((unit) => unit.quote.loose)) continue;
      compared++;
      const total = one.days.grams.reduce((sum, grams) => sum + grams, 0);
      const found = bestFor(one.units, one.goods, total)!.cost;
      const best = everything(one);
      // Of a set with packs left closed it counts the small ones, though a large one could be kept.
      if (one.goods.restKeeps || !one.goods.packKeeps) expect(found, `seed ${seed}`).toBeCloseTo(best, 4);
      expect(found, `seed ${seed}`).toBeGreaterThan(best - 1e-4);
      if (found > best + 1e-4) dearer++;
    }
    expect(compared).toBeGreaterThan(300);
    expect(dearer / compared).toBeLessThan(0.02);
  });
  it('is never too cheap and hardly ever dearer if packs are opened one after another', () => {
    let compared = 0;
    let dearer = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const one = randomCase(seed + 5000, true);
      if (one.units.some((unit) => unit.quote.loose)) continue;
      const found = bestThrough(one.units, one.goods, one.days)!;
      const best = everything(one);
      if (best === Infinity) continue;
      compared++;
      expect(found.cost, `seed ${seed}`).toBeGreaterThan(best - 1e-4);
      if (found.cost > best + 1e-4) dearer++;
    }
    expect(compared).toBeGreaterThan(200);
    expect(dearer / compared).toBeLessThan(0.03);
  });
  it('gives the same from the table as from the packs', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { units, goods } = randomCase(seed + 9000, false);
      const random = rng(seed);
      const table = tableFor(units, goods, 3000)!;
      for (let n = 0; n < 20; n++) {
        const grams = 1 + random() * 2990;
        const at = pieceAt(table, grams);
        const exact = bestFor(units, goods, grams)!;
        expect(table.base[at]! + table.slope[at]! * grams, `seed ${seed}, ${grams} g`).toBeCloseTo(
          exact.cost,
          4,
        );
        const weight = table.weight[at]!;
        expect(weight < 0 ? grams : weight).toBeGreaterThanOrEqual(grams - 1e-6);
      }
    }
  });
  it('never pays for more food with less money', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const { units, goods, days } = randomCase(seed + 20_000, seed % 2 === 0);
      const more = { at: days.at, grams: days.grams.map((grams, n) => grams + (n === seed % 3 ? 90 : 0)) };
      const cost = bestThrough(units, goods, days)!.cost;
      expect(cost).toBeGreaterThan(0);
      expect(bestFor(units, goods, 900)!.cost).toBeGreaterThanOrEqual(
        bestFor(units, goods, 800)!.cost - 1e-6,
      );
      if (days.at.length < 2)
        expect(bestThrough(units, goods, more)!.cost).toBeGreaterThanOrEqual(cost - 1e-6);
    }
  });
  it('does not depend on the order of the quotes', () => {
    const quotes = [
      quote(500, 200),
      quote(500, 200, { basis: 'estimate' }),
      quote(1000, 400),
      quote(250, 100),
    ];
    expect(coverWithQuotes([...quotes].reverse(), 1700)).toEqual(coverWithQuotes(quotes, 1700));
  });
});
