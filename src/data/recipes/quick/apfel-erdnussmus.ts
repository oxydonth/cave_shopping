import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'apfel-erdnussmus',
  title: {
    en: 'Apple with peanut butter',
    de: 'Apfel mit Erdnussmus',
  },
  cuisine: 'other',
  slots: ['snack'],
  items: [
    {
      ingredientId: 'apple',
      grams: 360,
      raw: true,
    },
    {
      ingredientId: 'peanut-butter',
      grams: 40,
    },
  ],
  steps: ['Cut {apple} into wedges and serve with {peanut-butter} for dipping.'],
  minutes: {
    active: 3,
    total: 3,
  },
  leftovers: {
    days: 0,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
