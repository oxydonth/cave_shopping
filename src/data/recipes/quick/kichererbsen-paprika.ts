import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kichererbsen-paprika',
  title: {
    en: 'Oven chickpeas with paprika',
    de: 'Geröstete Kichererbsen',
  },
  cuisine: 'other',
  slots: ['snack'],
  items: [
    {
      ingredientId: 'chickpeas-can',
      grams: 265,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 10,
    },
    {
      ingredientId: 'sweet-paprika',
      grams: 3,
    },
    {
      ingredientId: 'salt',
      grams: 2,
    },
    {
      ingredientId: 'cumin',
      grams: 1,
    },
  ],
  steps: [
    'Heat the oven to 200 °C. Drain and rinse {chickpeas-can} and dry them well.',
    'Toss them with {rapeseed-oil}, {sweet-paprika}, {cumin} and {salt} on a tray.',
    'Roast for about 30 minutes, shaking once, until golden and crisp.',
    'Cool on the tray. Keep leftovers in a box in the fridge, put in within 2 hours, and eat by the next day; they soften.',
  ],
  minutes: {
    active: 5,
    total: 35,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
