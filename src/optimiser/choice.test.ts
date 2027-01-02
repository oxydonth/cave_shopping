// privacy: sample-data
// Which shop, and when two: with options written by hand, so that every cent counts.
import { describe, expect, it } from 'vitest';
import type { PlannedLine, ShopOption } from '../domain/types.ts';
import { chooseShop, pairOf, priceError } from './choice.ts';
import { PRICE_MARGIN } from './limits.ts';

/** `lines`: food, shop, cents, and how much of that is estimated. */
function option(
  score: number,
  lines: [food: string, chain: string, cents: number, estimated: number][],
  more: Partial<ShopOption> = {},
): ShopOption {
  const sum = (at: 2 | 3) => lines.reduce((all, line) => all + line[at], 0);
  return {
    chains: [...new Set(lines.map((line) => line[1]))],
    lines: lines.map(
      ([ingredientId, chain, cents, estimatedCents]) =>
        ({ id: `${chain}|${ingredientId}`, ingredientId, chain, cents, estimatedCents }) as PlannedLine,
    ),
    scoreCents: score,
    foodCostCents: score,
    tillCents: sum(2),
    estimatedCents: sum(3),
    coverage: 'complete',
    ...more,
  } as ShopOption;
}
const rules = { priceMargin: PRICE_MARGIN, usualChain: null as string | null, thresholdCents: 800 };

describe('the shop', () => {
  const known = option(5000, [['a', 'shop-a', 5000, 0]]);
  const unknown = option(4999, [
    ['a', 'shop-b', 2500, 2500],
    ['b', 'shop-b', 2499, 2499],
  ]);

  it('is the known one if the unknown one is a cent cheaper', () => {
    const found = chooseShop([unknown, known], rules)!;
    expect(found.option).toBe(known);
    expect(found.choice).toBe('betterKnown');
    expect(found.nearlySame).toBe(true);
  });

  it('is the unknown one if its lead is larger than the error', () => {
    const error = priceError(unknown, known, PRICE_MARGIN);
    expect(error).toBeCloseTo(0.15 * Math.hypot(2500, 2499), 6);
    const at = (score: number) => chooseShop([{ ...unknown, scoreCents: score }, known], rules)!;
    expect(at(Math.ceil(5000 - error)).option).toBe(known);
    expect(at(Math.floor(5000 - error) - 1)).toMatchObject({ choice: 'price', nearlySame: false });
    expect(at(Math.floor(5000 - error) - 1).option.chains).toEqual(['shop-b']);
  });

  it('is never the dearer of two known ones', () => {
    // The lead over the dearest rests on guesses, that over the one between them does not.
    const lead = { ...unknown, scoreCents: 4000 };
    const between = option(4700, [['a', 'shop-c', 4700, 0]]);
    const guessOf = (_: ShopOption, other: ShopOption) => (other === known ? 1000 : 0);
    expect(chooseShop([lead, between], rules, guessOf)!.option).toBe(lead);
    expect(chooseShop([lead, known, between], rules, guessOf)!.option).toBe(between);
  });

  it('is never the dearer of two known ones because an unknown one is there', () => {
    const cheap = (estimated: number) => option(4400, [['a', 'shop-c', 4400, estimated]]);
    const lead = { ...unknown, scoreCents: 4300 };
    const guessOf = (one: ShopOption) => (one === lead ? 1000 : 0);
    for (const usualChain of [null, 'shop-a', 'shop-b', 'shop-c'])
      // Known from end to end, and with a fifth of it guessed: 600 cents are more than that explains.
      for (const between of [cheap(0), cheap(880)]) {
        const choose = (options: ShopOption[]) => chooseShop(options, { ...rules, usualChain }, guessOf)!;
        expect(choose([known, between]).option).toBe(between);
        expect(choose([known, between, lead])).toMatchObject({ option: between, choice: 'betterKnown' });
      }
    // If nobody can tell those two apart either, it is the better known or the usual one, as without it.
    const close = option(4990, [['a', 'shop-c', 4990, 400]]);
    for (const usualChain of [null, 'shop-a'])
      for (const options of [
        [known, close],
        [known, close, lead],
      ]) {
        const expected = usualChain === null ? close : known;
        expect(chooseShop(options, { ...rules, usualChain }, guessOf)!.option).toBe(expected);
      }
  });

  it('is not one that leads only by guesses', () => {
    const lead = { ...unknown, scoreCents: 4300 };
    expect(chooseShop([lead, known], rules)!.option).toBe(lead);
    const found = chooseShop([lead, known], rules, (one) => (one === lead ? 300 : 0))!;
    expect(found.option).toBe(known);
    expect(found.choice).toBe('betterKnown');
  });

  it('is the usual one among equals, and the cheapest of equally known ones otherwise', () => {
    const half = (score: number, chain: string) => option(score, [['a', chain, 5000, 2100]]);
    const options = [half(4990, 'shop-c'), half(5000, 'shop-a'), half(5010, 'shop-b')];
    expect(chooseShop(options, { ...rules, usualChain: 'shop-b' })).toMatchObject({
      option: options[2],
      choice: 'usual',
    });
    expect(chooseShop(options, { ...rules, usualChain: 'shop-c' })!.choice).toBe('price');
    expect(chooseShop(options, rules)).toMatchObject({
      option: options[0],
      choice: 'price',
      nearlySame: true,
    });
    expect(chooseShop([], rules)).toBeNull();
  });

  it('counts an estimate that two options share only once it differs', () => {
    const a = option(1, [['a', 'shop-a', 1000, 1000]]);
    const b = option(1, [
      ['a', 'shop-a', 1000, 1000],
      ['b', 'shop-b', 400, 400],
    ]);
    expect(priceError(a, b, 0.5)).toBe(200);
    expect(priceError(b, a, 0.5)).toBe(200);
  });
});

describe('a second shop', () => {
  const single = option(6000, [['a', 'shop-a', 6000, 0]]);
  const two = (saving: number, estimated = 0, more: Partial<ShopOption> = {}) =>
    option(
      6000 - saving,
      [
        ['a', 'shop-a', 3000, 0],
        ['b', 'shop-b', 2100, estimated],
      ],
      more,
    );

  it('pays from 800 cents', () => {
    expect(pairOf(two(799), single, single, rules)).toBeNull();
    expect(pairOf(two(800), single, single, rules)).toMatchObject({ savingCents: 800, errorCents: 0 });
  });

  it('must save food money and score, each enough', () => {
    expect(pairOf(two(900, 0, { foodCostCents: 5300 }), single, single, rules)).toBeNull();
    expect(pairOf(two(900, 0, { scoreCents: 5300 }), single, single, rules)).toBeNull();
  });

  it('must still save something if the estimates are wrong', () => {
    const margin = (error: number) => ({ ...rules, priceMargin: error / 2100 });
    expect(pairOf(two(800, 2100), single, single, margin(801))).toBeNull();
    expect(pairOf(two(800, 2100), single, single, margin(799))).toMatchObject({ errorCents: 799 });
    expect(pairOf(two(800), single, single, rules, () => 801)).toBeNull();
  });

  it('is only ever dropped by a larger margin', () => {
    for (const estimated of [0, 500, 2100]) {
      const found = [0, 0.1, 0.2, 0.4, 0.8, 1.6].map(
        (priceMargin) => pairOf(two(900, estimated), single, single, { ...rules, priceMargin }) !== null,
      );
      expect(found[0]).toBe(true);
      expect(found).toEqual([...found].sort((a, b) => Number(b) - Number(a)));
      expect(found.at(-1)).toBe(estimated === 0 || 1.6 * estimated < 900);
    }
  });

  it('must be better than the cheapest shop too, not only than the one that was chosen', () => {
    const cheapest = option(5700, [['a', 'shop-c', 5700, 0]]);
    expect(pairOf(two(1000), single, cheapest, rules)).toBeNull();
    expect(pairOf(two(1100), single, cheapest, rules)).toMatchObject({ savingCents: 1100 });
  });

  it('needs all offers of all shops, and something from both', () => {
    expect(pairOf(two(900, 0, { coverage: 'partial' }), single, single, rules)).toBeNull();
    expect(pairOf(two(900), { ...single, coverage: 'partial' }, single, rules)).toBeNull();
    const one = option(5000, [['a', 'shop-a', 5000, 0]], { chains: ['shop-a', 'shop-b'] });
    expect(pairOf(one, single, single, rules)).toBeNull();
  });
});
