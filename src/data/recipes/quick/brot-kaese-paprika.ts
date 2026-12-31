import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'brot-kaese-paprika',
  title: {
    en: 'Wholegrain bread with cheese',
    de: 'Vollkornbrot mit Käse und Paprika',
  },
  cuisine: 'german',
  slots: ['breakfast', 'lunch', 'snack'],
  items: [
    {
      ingredientId: 'bell-pepper',
      grams: 300,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'wholemeal-bread',
      grams: 220,
    },
    {
      ingredientId: 'gouda',
      grams: 80,
      raw: true,
    },
    {
      ingredientId: 'quark-low-fat',
      grams: 80,
      raw: true,
    },
  ],
  steps: [
    'Spread {quark-low-fat} on {wholemeal-bread}.',
    'Lay {gouda} on top.',
    'Cut {bell-pepper} into strips and put them in their own bowl at the table; everyone takes what they like.',
  ],
  minutes: {
    active: 5,
    total: 5,
  },
  leftovers: {
    days: 0,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
