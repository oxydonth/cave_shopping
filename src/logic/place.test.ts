import { describe, expect, it } from 'vitest';
import type { Ingredient } from '../domain/types.ts';
import { defaultPlace, freezerSpace } from './place.ts';
import { FOODS, food } from './test/mini.ts';
import { poolIngredients } from './test/pool.ts';

const of = (id: string): Ingredient => (FOODS.get(id) ?? poolIngredients.get(id))!;
const made = (id: string, aisle: Ingredient['aisle'], opened: number, more: Partial<Ingredient> = {}) =>
  food(id, aisle, [100, 1], [400, opened], [500], more);

describe('defaultPlace', () => {
  it.each([
    ['peas', false, 'freezer'],
    ['peas', true, 'freezer'],
    ['mince', false, 'fridge'],
    ['fish', false, 'fridge'],
    ['milk', false, 'fridge'],
    ['radish', false, 'fridge'],
    ['onion', false, 'cupboard'],
    ['avocado', false, 'cupboard'],
    ['tomato', false, 'cupboard'],
    ['potato-waxy', false, 'cupboard'],
    ['bread', false, 'cupboard'],
    ['rice', true, 'cupboard'],
    ['chopped-tomatoes', false, 'cupboard'],
    ['chopped-tomatoes', true, 'fridge'],
  ])('%s, opened: %s', (id, opened, place) => {
    expect(defaultPlace(of(id), opened)).toBe(place);
  });

  it('puts an opened jar in the fridge up to 30 days', () => {
    expect(defaultPlace(made('a', 'oils', 30), true)).toBe('fridge');
    expect(defaultPlace(made('a', 'oils', 31), true)).toBe('cupboard');
  });

  it('knows own ingredients by their family, but keeps spring onions cold', () => {
    expect(defaultPlace(made('0f1c', 'produce', 5, { family: 'potato' }), false)).toBe('cupboard');
    expect(defaultPlace(made('spring-onion', 'produce', 5, { family: 'onion' }), false)).toBe('fridge');
  });
});

describe('freezerSpace', () => {
  it.each([
    ['bread', 300, 900],
    ['peas', 750, 1125],
    ['berries', 500, 750],
    ['mince', 400, 400],
    ['chives', 25, 75],
    ['saithe-frozen', 400, 400],
    ['butter', 250, 250],
  ])('%s %i g', (id, grams, room) => {
    expect(freezerSpace(of(id), grams)).toBe(room);
  });
});
