// privacy: sample-data
// The real price book and the search together: offers, cards, days, and shops of which little is known.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { addDays } from '../domain/dates.ts';
import type { Offer, PriceBookInput, PricePoint } from '../domain/types.ts';
import { isLoose } from '../logic/packs.ts';
import { createPriceBook } from '../prices/book.ts';
import { starterPrices } from '../prices/starter/index.ts';
import { explainShop } from './explain.ts';
import { TIERS } from './limits.ts';
import { collectQuotes } from './quotes.ts';
import { compare } from './shops.ts';
import { invented } from './test/data.ts';

const DAY = '2027-01-09';
const book = (more: Partial<PriceBookInput> = {}) =>
  createPriceBook({
    offers: [],
    points: [],
    decisions: [],
    notSold: [],
    starter: starterPrices,
    ingredients: [...ingredients.values()],
    brands: [],
    shared: [],
    today: DAY,
    ...more,
  });

const offer = (more: Partial<Offer>): Offer => ({
  id: 'offer-1',
  chain: 'shop-a',
  title: 'Butter',
  priceCents: 99,
  usualCents: 199,
  pack: { amount: 250, unit: 'g', loose: false },
  packCount: 1,
  packText: '250 g',
  hints: [],
  validFrom: '2027-01-08',
  validTo: '2027-01-10',
  validToAssumed: false,
  condition: 'none',
  source: 'auto',
  fetchedAt: '2027-01-08T06:00:00Z',
  ...more,
});
const offersIn = (one: Offer, day: string, cards: string[]) =>
  collectQuotes(book({ offers: [one] }), ['butter'], ['shop-a', 'shop-b'], day, cards).filter(
    (quote) => quote.basis === 'offer',
  );

describe('collectQuotes', () => {
  it('asks for each food in each shop once, and gives copies', () => {
    const one = book();
    const quotes = collectQuotes(one, ['butter', 'butter', 'egg'], ['shop-a', 'shop-b'], DAY, []);
    const keys = new Set(quotes.map((quote) => `${quote.ingredientId}|${quote.chain}`));
    expect(keys.size).toBe(4);
    const again = one.quotes('butter', 'shop-a', DAY, []);
    expect(quotes.find((quote) => quote.ingredientId === 'butter')).toEqual(again[0]);
    expect(again).not.toContain(quotes.find((quote) => quote.ingredientId === 'butter'));
  });

  it('knows an offer on its days only', () => {
    for (const [day, count] of [
      ['2027-01-07', 0],
      ['2027-01-08', 1],
      ['2027-01-10', 1],
      ['2027-01-11', 0],
    ] as const)
      expect(offersIn(offer({}), day, []), day).toHaveLength(count);
  });

  it('calls a price known only as long as the price book does', () => {
    const point = (ingredientId: string, seenOn: string): PricePoint => ({
      ingredientId,
      chain: 'shop-a',
      packGrams: 1000,
      packCount: 1,
      loose: false,
      organic: false,
      priceCents: 200,
      seenOn,
      source: 'shelf',
      promo: false,
      titleKey: null,
      ref: 'one',
    });
    const basisOf = (id: string, seenOn: string) =>
      collectQuotes(book({ points: [point(id, seenOn)] }), [id], ['shop-a'], DAY, []).map((one) => one.basis);
    for (const [id, days] of [
      ['tomato', 42],
      ['butter', 90],
      ['basmati-rice', 180],
    ] as const) {
      expect(basisOf(id, addDays(DAY, -days)), id).toEqual(['known']);
      expect(basisOf(id, addDays(DAY, -days - 1)), id).toEqual(['estimate']);
    }
  });

  it('knows a card or app price only for those who have it', () => {
    for (const condition of ['card', 'app'] as const) {
      expect(offersIn(offer({ condition }), DAY, [])).toHaveLength(0);
      expect(offersIn(offer({ condition }), DAY, [`shop-b:${condition}`])).toHaveLength(0);
      expect(offersIn(offer({ condition }), DAY, [`shop-a:${condition}`])).toHaveLength(1);
    }
  });
});

describe('a shop without a single known price', () => {
  const given = invented(6601, { shops: 3, offers: 0, home: 0 }).input;
  const ids = [...new Set(given.quotes.map((quote) => quote.ingredientId))];
  /** Prices seen at the shelf of one shop: all sizes, or only the largest. */
  const seen = (chain: string, level: number, sizes: 'all' | 'largest'): PricePoint[] =>
    ids.flatMap((ingredientId) => {
      const food = ingredients.get(ingredientId)!;
      const centsPerKg = starterPrices.find((one) => one.ingredientId === ingredientId)!.centsPerKg * level;
      const loose = isLoose(food);
      const all = loose ? [1000] : food.packs.map((pack) => pack.grams);
      return (sizes === 'all' ? all : [Math.max(...all)]).map((packGrams) => ({
        ingredientId,
        chain,
        packGrams,
        packCount: 1,
        loose,
        organic: false,
        priceCents: Math.max(1, Math.round((centsPerKg * packGrams) / 1000)),
        seenOn: '2027-01-04',
        source: 'shelf' as const,
        promo: false,
        titleKey: null,
        ref: `${chain}-${ingredientId}-${packGrams}`,
      }));
    });
  const compareAt = (points: PricePoint[], chains: string[]) => {
    const quotes = collectQuotes(book({ points }), ids, chains, DAY, []);
    const input = { ...given, chains, quotes, usualChain: null };
    return { input, found: compare(input, { tier: TIERS.small }).result };
  };

  it('does not win by small packs that nobody has seen there', () => {
    const { input, found } = compareAt(seen('shop-a', 1, 'largest'), ['shop-a', 'shop-b']);
    expect(found.best!.chains).toEqual(['shop-a']);
    expect(found.best!.estimatedCents).toBe(0);
    const guess = found.ranked.find((option) => option.chains[0] === 'shop-b')!;
    expect(guess.estimatedCents).toBe(guess.tillCents);
    expect(explainShop(input, guess, found.best!).isSure).toBe(false);
  });

  it('does not win over a dear shop because a third one is cheap', () => {
    const dear = seen('shop-a', 1.25, 'all');
    const all = compareAt([...dear, ...seen('shop-c', 0.75, 'all')], ['shop-a', 'shop-b', 'shop-c']);
    expect(all.found.best!.chains).toEqual(['shop-c']);
    // Two cheap shops are known but not among those to choose from: the middle price, which shop-b is taken
    // to ask, is a cheap one.
    const cheap = [...seen('shop-c', 0.75, 'all'), ...seen('shop-d', 0.8, 'all')];
    const { input, found } = compareAt([...dear, ...cheap], ['shop-a', 'shop-b']);
    expect(found.ranked[0]!.chains).toEqual(['shop-b']);
    // Its lead is only guessed: nobody says that they cost about the same.
    expect(found).toMatchObject({
      choice: 'betterKnown',
      others: [{ chain: 'shop-b', kind: 'unsure' }],
      nearlySame: false,
      pair: null,
    });
    expect(found.best!.chains).toEqual(['shop-a']);
    const why = explainShop(input, found.runnerUp!, found.best!);
    expect(why).toMatchObject({ chains: ['shop-b'], isSure: false, estimatedShare: 1 });
    expect(why.guessedCents).toBeGreaterThan(300);
  });
});
