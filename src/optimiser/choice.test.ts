// privacy: sample-data
// Which shop, and when two: with options written by hand, so that every cent counts.
import { describe, expect, it } from 'vitest';
import { rng } from '../domain/random.ts';
import type { PlannedLine, ShopOption } from '../domain/types.ts';
import { byScore, chooseShop, compareFood, pairOf, priceError } from './choice.ts';
import { PRICE_MARGIN, SAME_SHARE, WORTH_SAYING } from './limits.ts';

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
  });

  it('is the unknown one if its lead is larger than the error', () => {
    const error = priceError(unknown, known, PRICE_MARGIN);
    expect(error).toBeCloseTo(0.15 * Math.hypot(2500, 2499), 6);
    const at = (score: number) => chooseShop([{ ...unknown, scoreCents: score }, known], rules)!;
    expect(at(Math.ceil(5000 - error)).option).toBe(known);
    expect(at(Math.floor(5000 - error) - 1)).toMatchObject({ choice: 'price' });
    expect(at(Math.floor(5000 - error) - 1).option.chains).toEqual(['shop-b']);
  });

  it('is not turned round by a dearer one', () => {
    // The lead over the dearest rests on guesses, that over the one between them does not.
    const lead = { ...unknown, scoreCents: 4000 };
    const between = option(4700, [['a', 'shop-c', 4700, 0]]);
    const guessOf = (one: ShopOption, other: ShopOption) => (one === lead && other === known ? 1000 : 0);
    expect(chooseShop([lead, between], rules, guessOf)!.option).toBe(lead);
    expect(chooseShop([lead, known], rules, guessOf)!.option).toBe(known);
    expect(chooseShop([lead, known, between], rules, guessOf)).toMatchObject({
      option: lead,
      choice: 'price',
    });
  });

  it('is not the usual one if that is surely dearer than any other, also than one that does not win', () => {
    // Each differs from the next one in one food, guessed in the cheapest shop: 315 cents of it are in doubt.
    const lowest = option(4000, [
      ['a', 'shop-b', 2100, 2100],
      ['b', 'shop-b', 19_000, 0],
    ]);
    const between = option(4100, [['a', 'shop-c', 21_100, 0]]);
    const usual = option(4250, [['a', 'shop-a', 21_100, 0]]);
    const choose = (options: ShopOption[]) => chooseShop(options, { ...rules, usualChain: 'shop-a' })!;
    expect(choose([lowest, usual])).toMatchObject({ option: usual, choice: 'usual' });
    expect(choose([between, usual])).toMatchObject({ option: between, choice: 'price' });
    expect(choose([lowest, between, usual])).toMatchObject({ option: lowest, choice: 'price' });
  });

  it('is never the dearer of two known ones because an unknown one is there', () => {
    const cheap = (estimated: number) => option(4400, [['a', 'shop-c', 4400, estimated]]);
    const lead = { ...unknown, scoreCents: 4300 };
    const guessOf = (one: ShopOption) => (one === lead ? 1000 : 0);
    for (const usualChain of [null, 'shop-a', 'shop-c'])
      // Known from end to end, and with a fifth of it guessed: 600 cents are more than that explains.
      for (const between of [cheap(0), cheap(880)]) {
        const choose = (options: ShopOption[]) => chooseShop(options, { ...rules, usualChain }, guessOf)!;
        const choice = usualChain === 'shop-c' ? 'usual' : 'betterKnown';
        expect(choose([known, between]).option).toBe(between);
        expect(choose([known, between, lead])).toMatchObject({ option: between, choice });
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
    });
    expect(chooseShop([], rules)).toBeNull();
  });

  /** The usual shop, of 21 foods for 250 cents each; so many of them only guessed. */
  const usualShop = (score: number, guessed: number) =>
    option(
      score,
      Array.from({ length: 21 }, (_, n) => [`food-${n}`, 'shop-b', 250, n < guessed ? 250 : 0]),
    );
  const atUsual = { ...rules, usualChain: 'shop-b' };

  it('is the usual one also if less is known of it, as long as nobody can tell them apart', () => {
    // All prices guessed: then single ones may be wrong by 0.15 × √21 × 250 = 172 cents in all.
    expect(Math.round(priceError(known, usualShop(0, 21), PRICE_MARGIN))).toBe(172);
    for (const guessed of [0, 5, 21]) {
      const same = usualShop(5000, guessed);
      expect(chooseShop([known, same], rules)!.option).toBe(known);
      expect(chooseShop([known, same], atUsual)).toMatchObject({ option: same, choice: 'usual' });
      // Also if it is the cheapest, but another one would be chosen without the rule for it.
      const cheapest = usualShop(4999, guessed);
      const choice = guessed === 0 ? 'price' : 'usual';
      expect(chooseShop([known, cheapest], atUsual)).toMatchObject({ option: cheapest, choice });
    }
  });

  it('is not the usual one if known offers elsewhere are worth more than the error', () => {
    const choose = (score: number) => chooseShop([known, usualShop(score, 21)], atUsual)!;
    expect(choose(5172)).toMatchObject({ option: { chains: ['shop-b'] }, choice: 'usual' });
    expect(choose(5173)).toMatchObject({ option: known, choice: 'price' });
  });

  it('has little benefit from guesses of the usual one if they are more than half of it', () => {
    // 400 of the lead are there only because the guesses are dearer than what the known shop asks.
    const all = (one: ShopOption) => (one === known ? 400 : 0);
    const own = () => 0;
    const choose = (score: number, guessed: number) =>
      chooseShop([known, usualShop(score, guessed)], atUsual, all, own)!;
    expect(usualShop(0, 10).estimatedCents / usualShop(0, 10).tillCents).toBeLessThan(0.5);
    expect(choose(5500, 10)).toMatchObject({ option: { chains: ['shop-b'] }, choice: 'usual' });
    // The error is 124 cents, and as much again is all that they excuse.
    expect(choose(5248, 11)).toMatchObject({ option: { chains: ['shop-b'] }, choice: 'usual' });
    expect(choose(5249, 11)).toMatchObject({ option: known, choice: 'price' });
    // A lead that rests on guesses of the other shop is no real one.
    const blind = option(5000, [['a', 'shop-a', 5000, 5000]]);
    const guessed = usualShop(5900, 21);
    const both = (one: ShopOption) => (one === blind ? 1000 : 0);
    expect(chooseShop([blind, guessed], atUsual, both, both)!.option).toBe(guessed);
  });

  it('is not the usual one if the page would have to call another one cheaper', () => {
    // In the score 250 cents are in doubt, in the money for food alone 600 are not.
    const guessOf = (one: ShopOption) => (one.chains[0] === 'shop-a' ? 250 : 0);
    const cheap = { ...known, foodCostCents: 4400 };
    const choose = (food: number) =>
      chooseShop([cheap, { ...usualShop(5200, 0), foodCostCents: food }], atUsual, guessOf)!;
    expect(choose(4650).choice).toBe('usual');
    expect(choose(5000)).toMatchObject({ option: cheap, choice: 'price' });
  });

  it('keeps the rule, whatever the prices and guesses are', () => {
    const random = rng(4711);
    const upTo = (most: number): number => Math.floor(random() * most);
    const count = { price: 0, usual: 0, betterKnown: 0, guessed: 0, beaten: 0, turned: 0, chained: 0 };
    for (let n = 0; n < 20_000; n++) {
      const all = ['shop-a', 'shop-b', 'shop-c', 'shop-d', 'shop-e'].slice(0, 2 + upTo(4)).map((chain) => {
        const part = [0, 0.05, 0.12, 0.5, 1][upTo(5)]!;
        const cents = [1000 + upTo(1500), 1000 + upTo(1500)];
        const score = 5000 + upTo(900);
        return option(
          score,
          cents.map((price, at) => [`food-${at}`, chain, price, Math.round(part * price)]),
          { foodCostCents: score - 500 + upTo(500) },
        );
      });
      // Any numbers: then the rule holds for those that real prices give as well.
      const guesses = new Map(
        all.map((one) => [one, new Map(all.map((other) => [other, random() < 0.5 ? 0 : upTo(600)]))]),
      );
      const guessOf = (one: ShopOption, other: ShopOption) => guesses.get(one)!.get(other)!;
      const usualChain = random() < 0.5 ? null : 'shop-b';
      const part = random();
      const ownGuessOf = (one: ShopOption, other: ShopOption) => part * guessOf(one, other);
      const choose = (options: ShopOption[]) =>
        chooseShop(options, { ...rules, usualChain }, guessOf, ownGuessOf)!;
      const share = (one: ShopOption) => one.estimatedCents / one.tillCents;
      const isClearlyBetterKnown = (one: ShopOption, other: ShopOption) =>
        share(one) < share(other) - SAME_SHARE;
      const isSurelyCheaper = (one: ShopOption, other: ShopOption) =>
        other.scoreCents - one.scoreCents >
        Math.round(guessOf(one, other)) + Math.round(priceError(one, other, PRICE_MARGIN));

      const isCheaper = (one: ShopOption, other: ShopOption) =>
        isSurelyCheaper(one, other) ||
        (one.scoreCents < other.scoreCents &&
          Math.min(share(one), share(other)) < 1 &&
          other.foodCostCents - one.foodCostCents >= WORTH_SAYING &&
          other.foodCostCents - one.foodCostCents >
            Math.round(guessOf(one, other)) + Math.round(priceError(one, other, PRICE_MARGIN)));
      const isBeaten = (one: ShopOption, among = all) => among.some((other) => isCheaper(other, one));
      /** More than the error, and the guesses; those of the other shop count up to the error again. */
      const hasRealLead = (one: ShopOption, other: ShopOption) => {
        const error = Math.round(priceError(one, other, PRICE_MARGIN));
        const doubt = Math.min(Math.round(guessOf(one, other)), Math.round(ownGuessOf(one, other)) + error);
        return other.scoreCents - one.scoreCents > error + doubt;
      };
      const mayWin = (one: ShopOption) =>
        !isBeaten(one) && (share(one) <= 0.5 || !all.some((other) => hasRealLead(other, one)));

      const { option: won, choice } = choose(all);
      const say = `${n}: ${won.chains[0]}, ${choice}`;
      const usual = all.find((one) => one.chains[0] === usualChain);
      // 1. A shop that is surely cheaper than another always beats it.
      expect(isBeaten(won), say).toBe(false);
      // 2. Then the usual shop, 4. unless most of it is guessed and another one has a real lead.
      if (usual) expect(won === usual && choice !== 'betterKnown', say).toBe(mayWin(usual));
      if (usual && !isBeaten(usual) && !mayWin(usual)) count.guessed++;
      count[choice]++;
      if (choice === 'price') expect(won, say).toBe([...all].sort(byScore)[0]);
      // 3. Else no shop wins by guesses over one that is clearly better known, unless that one is beaten.
      for (const other of all) {
        if (choice === 'usual' || !isClearlyBetterKnown(other, won)) continue;
        expect(isBeaten(other), `${say} wins by guesses over ${other.chains[0]}`).toBe(true);
        if (!isCheaper(won, other)) count.beaten++;
      }
      // One more shop that does not win changes nothing between two others, unless it is better itself than the
      // one that won before, or beats a better known one that kept the new winner out.
      for (const added of all) {
        if (added === won || all.length < 3) continue;
        const without = all.filter((one) => one !== added);
        const before = choose(without).option;
        if (before === won) continue;
        count.turned++;
        const isBetter =
          choose([before, added]).option === added || (before === usual && hasRealLead(added, before));
        const hasOpened = without.some((one) => isClearlyBetterKnown(one, won) && isCheaper(added, one));
        if (!isBetter) count.chained++;
        expect(isBetter || hasOpened, `${say}, before ${added.chains[0]} came: ${before.chains[0]}`).toBe(
          true,
        );
      }
    }
    const { chained, guessed, ...often } = count;
    for (const [what, times] of Object.entries(often)) expect(times, what).toBeGreaterThan(20);
    expect(Math.min(chained, guessed)).toBeGreaterThan(0);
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

describe('what is said of another shop', () => {
  const best = option(5000, [['a', 'shop-a', 5000, 0]]);
  const other = (food: number, estimated = 0) => option(food, [['a', 'shop-b', food, estimated]]);
  const kindOf = (food: number, estimated = 0, guessOf?: (one: ShopOption, other: ShopOption) => number) =>
    compareFood(best, other(food, estimated), rules, guessOf).kind;

  it('is about the money for food, not about the score', () => {
    const dear = { ...other(5600), scoreCents: 4990 };
    expect(compareFood(best, dear, rules)).toEqual({ chain: 'shop-b', kind: 'dearer', foodCents: 600 });
    const cheap = { ...other(4300), scoreCents: 5010 };
    expect(compareFood(best, cheap, rules)).toEqual({ chain: 'shop-b', kind: 'cheaper', foodCents: -700 });
  });

  it('is surely dearer or cheaper only from 100 cents, and beyond all doubt', () => {
    expect([4900, 4901, 5099, 5100].map((food) => kindOf(food))).toEqual([
      'cheaper',
      'same',
      'same',
      'dearer',
    ]);
    // 0.15 of 3000 is 450: what single prices may be wrong by. The rest is the guess for all of them.
    expect([kindOf(5450, 3000), kindOf(5451, 3000)]).toEqual(['unsure', 'dearer']);
    expect([kindOf(5650, 3000, () => 200), kindOf(5651, 3000, () => 200)]).toEqual(['unsure', 'dearer']);
  });

  it('is "about the same" only if they cannot be 3 euros apart', () => {
    // The doubt is 200 cents, or 200 with the guesses of only one of them.
    const oneWay = (one: ShopOption) => (one === best ? 0 : 200);
    expect([kindOf(5100, 0, () => 200), kindOf(5101, 0, () => 200)]).toEqual(['same', 'unsure']);
    expect([kindOf(5090, 0, oneWay), kindOf(4900, 0, oneWay), kindOf(4899, 0, oneWay)]).toEqual([
      'same',
      'same',
      'unsure',
    ]);
  });

  it('is nothing if no price of either is known', () => {
    const blind = option(5000, [['a', 'shop-a', 5000, 5000]]);
    expect(compareFood(blind, other(5000, 5000), rules).kind).toBe('unsure');
    expect(compareFood(blind, other(9000, 9000), { priceMargin: 0 }).kind).toBe('unsure');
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
