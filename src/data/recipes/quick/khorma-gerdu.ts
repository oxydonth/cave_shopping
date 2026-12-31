import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'khorma-gerdu',
  title: {
    en: 'Dates with walnuts',
    de: 'Datteln mit Walnüssen',
    faLatin: 'Khorma-o Gerdu',
  },
  cuisine: 'persian',
  slots: ['snack'],
  items: [
    {
      ingredientId: 'dates',
      grams: 100,
      raw: true,
    },
    {
      ingredientId: 'walnuts',
      grams: 30,
      raw: true,
    },
  ],
  steps: ['Take out the stones if there are any, and fill or serve {dates} with {walnuts}.'],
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
