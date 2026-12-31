import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'brot-ei-gurke',
  title: {
    en: 'Wholegrain bread with egg',
    de: 'Vollkornbrot mit Ei und Gurke',
  },
  cuisine: 'german',
  slots: ['breakfast', 'lunch'],
  items: [
    {
      ingredientId: 'wholemeal-bread',
      grams: 240,
    },
    {
      ingredientId: 'egg',
      grams: 220,
    },
    {
      ingredientId: 'cucumber',
      grams: 200,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'mustard',
      grams: 10,
      plate: true,
    },
    {
      ingredientId: 'chives',
      grams: 5,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'salt',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.3,
    },
  ],
  steps: [
    'Boil {egg} for 10 minutes, until set all the way through, then cool under cold water and peel.',
    'Slice the eggs onto {wholemeal-bread} and season with {salt} and {black-pepper}.',
    'Put {cucumber}, sliced, and {chives}, chopped, in separate small bowls, and {mustard} in another; everyone takes what they like at the table.',
  ],
  minutes: {
    active: 12,
    total: 12,
  },
  leftovers: {
    days: 0,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
