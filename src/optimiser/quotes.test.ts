// privacy: sample-data
// The real price book and the search together: offers, cards, days, and shops of which little is known.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import type { Offer, PriceBookInput } from '../domain/types.ts';
import { createPriceBook } from '../prices/book.ts';
import { starterPrices } from '../prices/starter/index.ts';
import { collectQuotes } from './quotes.ts';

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

  it('knows a card or app price only for those who have it', () => {
    for (const condition of ['card', 'app'] as const) {
      expect(offersIn(offer({ condition }), DAY, [])).toHaveLength(0);
      expect(offersIn(offer({ condition }), DAY, [`shop-b:${condition}`])).toHaveLength(0);
      expect(offersIn(offer({ condition }), DAY, [`shop-a:${condition}`])).toHaveLength(1);
    }
  });
});
