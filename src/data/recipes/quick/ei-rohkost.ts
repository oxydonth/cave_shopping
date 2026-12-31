import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'ei-rohkost',
  title: {
    en: 'Boiled eggs with raw vegetables',
    de: 'Gekochte Eier mit Rohkost',
  },
  cuisine: 'german',
  slots: ['snack'],
  items: [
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
      ingredientId: 'radish',
      grams: 100,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'mustard',
      grams: 10,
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
    'Put {cucumber} and {radish}, sliced, in separate small bowls, and {mustard} in another; everyone takes what they like at the table.',
    'Halve the eggs, season with {salt} and {black-pepper}.',
    'Keep unpeeled leftover eggs in the fridge, at 7 °C or colder, and eat by the next day.',
  ],
  minutes: {
    active: 12,
    total: 12,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
