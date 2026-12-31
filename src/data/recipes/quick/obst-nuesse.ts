import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'obst-nuesse',
  title: {
    en: 'Fruit with almonds',
    de: 'Obst mit Mandeln',
  },
  cuisine: 'other',
  slots: ['snack'],
  items: [
    {
      ingredientId: 'apple',
      grams: 250,
      raw: true,
    },
    {
      ingredientId: 'orange',
      grams: 200,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'almonds',
      grams: 30,
      raw: true,
    },
  ],
  steps: [
    'Cut {apple} into wedges and share them between two plates.',
    'Peel {orange} and put it in its own bowl; everyone takes what they like.',
    'Share {almonds} between the plates.',
  ],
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
