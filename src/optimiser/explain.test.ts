// privacy: sample-data
// Every reason that is given must be true: checked against the week itself, and by planning again without
// the thing that is named.
import { describe, expect, it } from 'vitest';
import type { MealReason, OptimiseInput, ShopOption } from '../domain/types.ts';
import { dishId } from '../logic/nutrition.ts';
import { runs } from '../logic/test/random-week.ts';
import { explainShop } from './explain.ts';
import { TIERS } from './limits.ts';
import { reprice } from './reprice.ts';
import { compare } from './shops.ts';
import { invented, type Setting } from './test/data.ts';

const run = (input: OptimiseInput) => compare(input, { tier: TIERS.small }).result;
const input = (seed: number, setting: Setting = {}) => invented(seed, setting).input;

describe('the reasons of a meal', () => {
  it('name only what the dish really uses', () => {
    for (let seed = 8001; seed < 8001 + runs(10); seed++) {
      const given = input(seed, { shops: 2 });
      for (const { plan, lines, meals } of run(given).ranked) {
        expect(meals.map((meal) => meal.batchId)).toEqual(plan.batches.map((batch) => batch.id));
        const taken = new Map<string, number>();
        const named = new Set<string>();
        meals.forEach(({ why, usesUp, offers }, at) => {
          const recipe = given.recipes.get(plan.batches[at]!.recipeId)!;
          const foods = recipe.items.map((row) => row.ingredientId);
          for (const { stockId, ingredientId, grams, useBy } of usesUp) {
            const item = given.stock.find((one) => one.id === stockId)!;
            expect([item.ingredientId, item.useBy]).toEqual([ingredientId, useBy]);
            expect(foods).toContain(ingredientId);
            taken.set(stockId, (taken.get(stockId) ?? 0) + grams);
          }
          for (const { offerId, ingredientId } of offers) {
            expect(foods).toContain(ingredientId);
            named.add(offerId);
          }
          if (why === 'offer') expect(offers.length).toBeGreaterThan(0);
          if (why === 'stock' || why === 'useBy') expect(usesUp.length).toBeGreaterThan(0);
        });
        for (const [id, grams] of taken)
          expect(grams).toBeLessThanOrEqual(given.stock.find((one) => one.id === id)!.grams + 1e-6);
        const bought = lines.flatMap((line) => line.buys.flatMap(({ quote }) => quote.offerId ?? []));
        expect([...named].sort()).toEqual([...new Set(bought)].sort());
      }
    }
  });

  it('say what an offer saves against the ordinary price of that shop', () => {
    const given = input(8021, { shops: 1, home: 0, known: [0.5] });
    const { meals, lines } = run(given).best!;
    const offers = new Map(meals.flatMap((meal) => meal.offers).map((one) => [one.offerId, one]));
    expect(offers.size).toBeGreaterThan(5);
    for (const { offerId, ingredientId, savingCents, estimated } of offers.values()) {
      const { quote, times } = lines
        .flatMap((line) => line.buys)
        .find((buy) => buy.quote.offerId === offerId)!;
      const shelf = given.quotes.filter((one) => one.ingredientId === ingredientId && one.basis !== 'offer');
      const least = Math.min(...shelf.map((one) => one.priceCents / one.packGrams));
      const instead = least * quote.packGrams * quote.packCount * times;
      expect(savingCents).toBe(Math.max(0, Math.round(instead - quote.priceCents * times)));
      expect(estimated).toBe(shelf[0]!.basis === 'estimate');
    }
  });

  it('hold: without the thing that is named another dish wins', { timeout: 300_000 }, () => {
    const count = { useBy: 0, offer: 0, stock: 0 };
    const right = { ...count };
    const spoils = { expected: 0, said: 0 };
    for (let seed = 8101; seed < 8101 + runs(40); seed++) {
      // Settled dishes must stay possible if nothing is at home: with room in the freezer they do.
      const given = { ...input(seed, { shops: 1, home: 0.35, known: [1] }), freezerGrams: 8000 };
      const { plan } = run(given).best!;
      // All is settled but one dinner, so that every other dish can be tried for it.
      const free = plan.batches.filter((batch) =>
        plan.meals.some((meal) => meal.batchId === batch.id && meal.slot === 'dinner'),
      )[seed % 3]!;
      const keep = {
        batches: plan.batches.filter((batch) => batch !== free),
        meals: plan.meals.filter((meal) => meal.batchId !== free.id),
      };
      const settled = { ...given, keep };
      const chosen = (found: ShopOption) => {
        const at = found.plan.batches.findIndex(({ id }) => keep.batches.every((batch) => batch.id !== id));
        const why: MealReason['why'] = found.meals[at]!.why;
        return { why, dish: dishId(given.recipes.get(found.plan.batches[at]!.recipeId)!) };
      };
      const best = run(settled).best!;
      // Sometimes two dishes take the place of one.
      if (best.plan.batches.length !== plan.batches.length) continue;
      const { why, dish } = chosen(best);
      const calm = run({ ...settled, spoilWeight: 0 }).best;
      if (calm && calm.plan.batches.length === plan.batches.length && chosen(calm).dish !== dish) {
        spoils.expected++;
        if (why === 'useBy') spoils.said++;
      }
      if (why === 'price' || why === 'kept') continue;
      const without = {
        useBy: { spoilWeight: 0 },
        offer: { useUsualPrices: true },
        stock: { stock: given.stock.filter((item) => given.ingredients.get(item.ingredientId)!.stockUp) },
      }[why];
      count[why]++;
      const then = run({ ...settled, ...without }).best;
      expect(then, `seed ${seed}, ${why}`).not.toBeNull();
      if (chosen(then!).dish !== dish) right[why]++;
    }
    const sum = (all: typeof count) => all.useBy + all.offer + all.stock;
    expect(sum(count)).toBeGreaterThan(runs(40) / 5);
    // The reasons are found with the quick amounts, the dish with the exact ones.
    expect(sum(count) - sum(right)).toBeLessThanOrEqual(Math.max(1, 0.15 * sum(count)));
    // And the other way round: what was chosen so that nothing spoils says so.
    expect(spoils.expected).toBeGreaterThan(0);
    expect(spoils.expected - spoils.said).toBeLessThanOrEqual(Math.max(1, 0.2 * spoils.expected));
  });

  it('follow the prices of another day', () => {
    const given = input(8031, { shops: 1 });
    const { best } = run(given);
    expect(best!.meals.some((meal) => meal.offers.length > 0)).toBe(true);
    const later = reprice(best!, { ...given, useUsualPrices: true }, given.quotes);
    expect(later.meals.every((meal) => meal.offers.length === 0)).toBe(true);
    expect(later.meals.map((meal) => meal.why)).toEqual(best!.meals.map((meal) => meal.why));
  });
});

describe('why this shop', () => {
  it('adds up, in both directions', () => {
    for (let seed = 8201; seed < 8201 + runs(10); seed++) {
      const given = input(seed, { known: [0.9, 0.5, 0.2] });
      const [a, b] = run(given).ranked as [ShopOption, ShopOption];
      const one = explainShop(given, a, b);
      const other = explainShop(given, b, a);
      expect(one.foodCents + one.spoilingCents + one.tasteCents).toBe(b.scoreCents - a.scoreCents);
      expect([one.chains, one.against]).toEqual([a.chains, b.chains]);
      for (const part of ['foodCents', 'spoilingCents', 'tasteCents'] as const)
        expect(one[part] + other[part]).toBeCloseTo(0, 6);
      expect(one.errorCents).toBe(other.errorCents);
      expect(one.estimatedShare).toBeCloseTo(a.estimatedCents / a.tillCents, 9);
      const guessed = a.lines.filter((line) => line.buys.some(({ quote }) => quote.basis === 'estimate'));
      expect([...one.guessed].sort()).toEqual(guessed.map((line) => line.ingredientId).sort());
    }
  });

  it('claims a lead between two known shops only', () => {
    const level = [0.85, 1.1];
    const known = input(8221, { shops: 2, level, known: [1, 1], offers: 0 });
    const sure = run(known);
    expect(explainShop(known, sure.best!, sure.runnerUp!)).toMatchObject({
      chains: ['shop-a'],
      guessedCents: 0,
      errorCents: 0,
      isSure: true,
      estimatedShare: 0,
      guessed: [],
    });
    // The same prices, but those of the cheap shop are only guesses: nothing of the lead is left.
    const quotes = known.quotes.map((quote) =>
      quote.chain === 'shop-a' ? { ...quote, basis: 'estimate' as const } : quote,
    );
    const unsure = { ...known, quotes, usualChain: null };
    const found = run(unsure);
    expect(found).toMatchObject({ choice: 'betterKnown', others: [{ chain: 'shop-a', kind: 'unsure' }] });
    expect(sure.others).toMatchObject([{ chain: 'shop-b', kind: 'dearer' }]);
    expect(found.best!.chains).toEqual(['shop-b']);
    const lead = found.best!.scoreCents - found.runnerUp!.scoreCents;
    const why = explainShop(unsure, found.runnerUp!, found.best!);
    expect(lead).toBeGreaterThan(300);
    expect(why).toMatchObject({ isSure: false, estimatedShare: 1 });
    expect(why.guessedCents).toBeGreaterThan(0.8 * lead);
    expect(why.guessed).toHaveLength(found.runnerUp!.lines.length);
  });

  it('is never said of one shop what does not hold for it', { timeout: 300_000 }, () => {
    const count = { dearer: 0, cheaper: 0, same: 0, unsure: 0, nearlySame: 0 };
    for (let n = 0; n < runs(120); n++) {
      const known = [
        [0.95, 0.1, 0.7],
        [0.5, 0.4, 0.6],
        [1, 1, 1],
      ][n % 3]!;
      const shift = (at: number) => 1 + 0.06 * (((n * (at + 2)) % 5) - 2);
      const given = input(8301 + n, { shops: 3, known, level: [0, 1, 2].map(shift) });
      const { best, runnerUp, ranked, others, nearlySame, trip } = run(given);
      if (trip === 'no') {
        expect([others, nearlySame]).toEqual([[], false]);
        continue;
      }
      const shops = ranked.filter((one) => one.chains.length === 1 && one !== best);
      expect(others.map((one) => one.chain)).toEqual(shops.map((one) => one.chains[0]));
      for (const [at, other] of shops.entries()) {
        const { kind, foodCents } = others[at]!;
        const say = `seed ${8301 + n}, ${best!.chains[0]} and ${other.chains[0]}: ${kind}`;
        const here = explainShop(given, best!, other);
        const there = explainShop(given, other, best!);
        // Whatever is said of the food, the recommended shop is never surely the worse one.
        expect(there.isSure, say).toBe(false);
        expect(foodCents, say).toBe(here.foodCents);
        const holds = {
          dearer: foodCents >= 100 && foodCents > here.guessedCents + here.errorCents,
          cheaper: -foodCents >= 100 && -foodCents > there.guessedCents + there.errorCents,
          same:
            Math.abs(foodCents) + here.errorCents + Math.max(here.guessedCents, there.guessedCents) <= 300,
        };
        const isBlind = here.estimatedShare === 1 && there.estimatedShare === 1;
        if (kind === 'unsure')
          expect(isBlind || !(holds.dearer || holds.cheaper || holds.same), say).toBe(true);
        else expect(holds[kind] && !isBlind, say).toBe(true);
        count[kind]++;
        if (other !== runnerUp) continue;
        expect(nearlySame, say).toBe(kind === 'same' && !here.isSure);
        if (nearlySame) count.nearlySame++;
      }
    }
    for (const [what, times] of Object.entries(count)) expect(times, what).toBeGreaterThan(0);
  });

  it('names what the shop does not sell', () => {
    const given = input(8231, { shops: 2, home: 0 });
    const before = run(given).ranked.find((option) => option.chains[0] === 'shop-b')!;
    const missing = before.lines[0]!.ingredientId;
    const less = { ...given, notSold: [{ chain: 'shop-a', ingredientId: missing }] };
    const [a, b] = ['shop-a', 'shop-b'].map((chain) =>
      run(less).ranked.find((option) => option.chains[0] === chain)!,
    ) as [ShopOption, ShopOption];
    expect(b.lines.map((line) => line.ingredientId)).toContain(missing);
    expect(explainShop(less, a, b).notSold).toEqual([missing]);
    expect(explainShop(less, b, a).notSold).toEqual([]);
  });
});
