// Amounts as people buy them, on the real food data.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../../data/ingredients/index.ts';
import { setLang } from '../../i18n/lang.ts';
import { amountText } from '../list/amountText.ts';
import { amountOf, neededOf } from './shopping.ts';

const food = (id: string) => ingredients.get(id)!;
/** One of each of the first `n` pack sizes. */
const one = (id: string, n = 1) =>
  amountOf(
    food(id),
    food(id)
      .packs.slice(0, n)
      .map((p) => ({ grams: p.grams, count: 1 })),
  );

describe('amounts as people buy them', () => {
  it('counts eggs by the box', () => {
    expect(one('egg', 2)).toEqual([{ kind: 'pieces', unit: 'egg', count: 16, boxes: [10, 6] }]);
    expect(neededOf(food('egg'), 8 * food('egg').gramsPerPiece!)).toMatchObject({ count: 8, unit: 'egg' });
  });

  it('names the loose ones beside what comes in packs', () => {
    const { packs } = food('bell-pepper');
    const of = (label: string) => packs.find((p) => p.label.includes(label))!.grams;
    const bought = [
      { grams: of('3 Stück'), count: 2 },
      { grams: of('lose'), count: 2 },
    ];
    expect(amountText(food('bell-pepper'), bought)).toBe('8 peppers (3 + 3 + 2 loose)');
    setLang('de');
    expect(amountText(food('bell-pepper'), bought)).toBe('8 Paprika (3 + 3 + 2 lose)');
    setLang('en');
  });

  it('counts garlic in bulbs and lemons one by one', () => {
    expect(one('garlic')).toEqual([{ kind: 'pieces', unit: 'bulb', count: 3, boxes: [] }]);
    const loose = food('lemon').packs.findIndex((p) => p.label === 'lose');
    const { grams } = food('lemon').packs[loose]!;
    expect(amountOf(food('lemon'), [{ grams, count: 3 }])).toEqual([
      { kind: 'pieces', unit: 'lemon', count: 3, boxes: [] },
    ]);
  });

  it('names tins with what is left after draining', () => {
    expect(one('chickpeas-can')).toMatchObject([
      { kind: 'packs', count: 1, size: { grams: 240, container: 'tin', drained: true } },
    ]);
  });

  it('counts a head sold by itself, and weighs meat and fish', () => {
    expect(one('broccoli')).toEqual([{ kind: 'pieces', unit: 'piece', count: 1, boxes: [] }]);
    expect(one('salmon-fillet')).toMatchObject([{ kind: 'packs', count: 1 }]);
    expect(neededOf(food('salmon-fillet'), 300)).toEqual({ kind: 'weight', grams: 300 });
  });

  it('never names two pack sizes of a food with the same words', () => {
    for (const ingredient of ingredients.values()) {
      const words = ingredient.packs.map(({ grams }) => amountText(ingredient, [{ grams, count: 1 }]));
      expect(new Set(words).size, `${ingredient.id}: ${words.join(' | ')}`).toBe(
        new Set(ingredient.packs.map((p) => p.grams)).size,
      );
    }
  });

  it('gives every food an amount for every pack it is sold in', () => {
    for (const ingredient of ingredients.values()) {
      for (const { grams } of ingredient.packs) {
        expect(amountOf(ingredient, [{ grams, count: 2 }]), ingredient.id).toHaveLength(1);
      }
    }
  });
});
