import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'broetchen-quark-marmelade',
  title: {
    en: 'Rolls with quark and jam',
    de: 'Brötchen mit Quark und Marmelade',
  },
  cuisine: 'german',
  slots: ['breakfast'],
  items: [
    {
      ingredientId: 'quark-low-fat',
      grams: 300,
      raw: true,
    },
    {
      ingredientId: 'apple',
      grams: 200,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'wheat-roll',
      grams: 180,
    },
    {
      ingredientId: 'jam',
      grams: 50,
      plate: true,
    },
  ],
  steps: [
    'Cut {wheat-roll} in half and spread {quark-low-fat} on them.',
    'Put {jam} in a small bowl at the table; everyone takes what they like.',
    'Cut {apple} into wedges and put them in their own bowl beside it.',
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
