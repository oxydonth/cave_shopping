// Our list of Aldi Nord's products against our foods.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { knownFood, knownProducts } from './known.ts';
import { decisionKey, matchOffer, titleKey } from './match.ts';
import { starterPrices } from './starter/index.ts';
import { context } from './testing.ts';
import { packGrams } from './units.ts';

const listed = knownProducts.filter((entry) => entry[3] !== null);
const typical = new Map(starterPrices.map((s) => [s.ingredientId, s.centsPerKg]));

describe('our list of a shop’s products', () => {
  it('names each article once', () => {
    expect(new Set(knownProducts.map((e) => e[0])).size).toBe(knownProducts.length);
  });

  it('names only foods of ours, with a pack that can be weighed as that food', () => {
    const wrong = listed.filter(([, title, , food, , pack]) => {
      const ours = ingredients.get(food!);
      return !ours || (!!pack && !packGrams(ours, pack as never, title));
    });
    expect(wrong).toEqual([]);
  });

  it('has a plausible price per kilogram for each', () => {
    const odd = listed.flatMap(([, title, , food, cents, pack]) => {
      const usual = typical.get(food!);
      const grams = pack && packGrams(ingredients.get(food!)!, pack as never, title);
      if (!usual || !grams) return [];
      const ratio = (pack.loose ? (cents! * 1000) / pack.amount : (cents! * 1000) / grams) / usual;
      // own brands are cheap and organic or small packs dear
      return ratio < 0.2 || ratio > 5 ? [`${food} ${title} ${ratio.toFixed(2)}`] : [];
    });
    expect(odd).toEqual([]);
  });

  it('gives lactose-free foods to lactose-free products only', () => {
    const wrong = listed.filter(
      ([, title, , food]) => /laktosefrei/i.test(title) !== food!.endsWith('-lactose-free'),
    );
    expect(wrong).toEqual([]);
  });

  const [articleNo, title, packText, food] = listed.find((e) => e[3] === 'toast-bread')!;
  const product = { chain: 'aldi-nord', articleNo, title, packText };

  it('wins over the matcher, while title and pack are as we saw them', () => {
    expect(matchOffer(product, context())).toMatchObject({
      status: 'certain',
      ingredientIds: [food],
      reason: 'list',
    });
    expect(knownFood({ ...product, title: `${title} neu` })).toBeUndefined();
    expect(knownFood({ ...product, packText: '1-kg-Packung' })).toBeUndefined();
    expect(knownFood({ ...product, chain: 'penny' })).toBeUndefined();
  });

  it('says none of ours where we saw that', () => {
    const [a, t, p] = knownProducts.find((e) => e[3] === null)!;
    const other = { chain: 'aldi-nord', articleNo: a, title: t, packText: p };
    expect(matchOffer(other, context())).toMatchObject({ status: 'none', suggested: [] });
  });

  it('gives way to the household’s "Not this product"', () => {
    const decisions = context({
      decisions: [[decisionKey('aldi-nord', titleKey(product)), { verdict: 'never', ingredientIds: [] }]],
    } as never);
    expect(matchOffer(product, decisions).status).toBe('none');
  });
});
