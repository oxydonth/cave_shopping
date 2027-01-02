// Our list of Aldi Nord's products against our foods.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { knownFoods, knownProducts } from './known.ts';
import { decisionKey, matchOffer, titleKey } from './match.ts';
import { starterPrices } from './starter/index.ts';
import { context } from './testing.ts';
import { packGrams } from './units.ts';

// one line per food that an article is
const listed = knownProducts.flatMap((entry) => [entry[3] ?? []].flat().map((food) => ({ entry, food })));
const typical = new Map(starterPrices.map((s) => [s.ingredientId, s.centsPerKg]));

describe('our list of a shop’s products', () => {
  it('names each article once', () => {
    expect(new Set(knownProducts.map((e) => e[0])).size).toBe(knownProducts.length);
  });

  it('names only foods of ours, with a pack that can be weighed as that food', () => {
    const wrong = listed.filter(({ entry: [, title, , , , pack], food }) => {
      const ours = ingredients.get(food);
      return !ours || (!!pack && !packGrams(ours, pack as never, title));
    });
    expect(wrong).toEqual([]);
  });

  it('has a plausible price per kilogram for each', () => {
    const odd = listed.flatMap(({ entry: [, title, , , cents, pack], food }) => {
      const usual = typical.get(food);
      const grams = pack && packGrams(ingredients.get(food)!, pack as never, title);
      if (!usual || !grams) return [];
      const ratio = (pack.loose ? (cents! * 1000) / pack.amount : (cents! * 1000) / grams) / usual;
      // own brands are cheap and organic or small packs dear
      return ratio < 0.2 || ratio > 5 ? [`${food} ${title} ${ratio.toFixed(2)}`] : [];
    });
    expect(odd).toEqual([]);
  });

  it('gives lactose-free foods to lactose-free products only', () => {
    const wrong = listed.filter(
      ({ entry: [, title], food }) => /laktosefrei/i.test(title) !== food.endsWith('-lactose-free'),
    );
    expect(wrong).toEqual([]);
  });

  // the reviewer could swap these unnoticed: a title alone does not tell the fat
  it('keeps each fat content and each bird where we saw it', () => {
    const pinned = listed
      .filter(({ food }) => /^(milk|yoghurt)-\d|^(chicken|turkey)-/.test(food))
      .map(({ entry: [article], food }) => `${article} ${food}`);
    expect(pinned).toEqual([
      '1001870 chicken-whole',
      '1001892 yoghurt-3-5',
      '1007232 turkey-breast',
      '1016481 turkey-breast',
      '1018999 milk-3-5',
      '1019000 milk-1-5',
      '1019001 milk-1-5',
      '1019003 milk-3-5',
      '1019004 milk-1-5-lactose-free',
      '1019006 milk-3-5-lactose-free',
      '1026636 milk-3-5',
      '1042341 chicken-breast',
      '1043590 turkey-breast',
      '3180 turkey-breast',
      '3574 chicken-breast',
      '3700 chicken-breast',
      '4668 chicken-breast',
      '5122 milk-3-5',
      '6524 yoghurt-3-5',
      '6775 chicken-breast',
      '8998 chicken-breast',
    ]);
  });

  it('names an animal in the food where the title does', () => {
    const wrong = listed.filter(
      ({ entry: [, title], food }) =>
        (/hähnchen/i.test(title) && food.startsWith('turkey')) ||
        (/puten/i.test(title) && food.startsWith('chicken')),
    );
    expect(wrong).toEqual([]);
  });

  it('lists walnuts in the shell as none of ours, and the kernels as walnuts', () => {
    const food = (article: string) => knownProducts.find((e) => e[0] === article)![3];
    expect([food('1002720'), food('3614')]).toEqual([null, 'walnuts']);
  });

  it('gives each food of an article that is sold as several', () => {
    const [article, name, pack, foods] = knownProducts.find((e) => Array.isArray(e[3]))!;
    const several = { chain: 'aldi-nord', articleNo: article, title: name, packText: pack };
    expect(matchOffer(several, context())).toMatchObject({ status: 'certain', ingredientIds: foods });
  });

  it.each([
    ['Walnüsse', ['inShell'], 'ask'],
    ['Walnüsse in der Schale', [], 'ask'],
    ['Walnüsse', [], 'certain'],
    ['Spätzle', [], 'ask'],
    ['Frische Spätzle', [], 'certain'],
    ['Weinsauerkraut', [], 'ask'],
  ])('without the list, %s %j is %s', (title_, hints, status) => {
    const found = matchOffer({ title: title_, hints, source: 'auto' } as never, context());
    expect(found.status === 'certain' ? 'certain' : 'ask').toBe(status);
  });

  const toast = listed.find((e) => e.food === 'toast-bread')!;
  const [articleNo, title, packText] = toast.entry;
  const food = toast.food;
  const product = { chain: 'aldi-nord', articleNo, title, packText };

  it('wins over the matcher, while title and pack are as we saw them', () => {
    expect(matchOffer(product, context())).toMatchObject({
      status: 'certain',
      ingredientIds: [food],
      reason: 'list',
    });
    expect(knownFoods({ ...product, title: `${title} neu` })).toBeUndefined();
    expect(knownFoods({ ...product, packText: '1-kg-Packung' })).toBeUndefined();
    expect(knownFoods({ ...product, chain: 'penny' })).toBeUndefined();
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
