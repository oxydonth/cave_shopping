import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'mast-o-khiar',
  title: {
    en: 'Yoghurt with cucumber and mint',
    de: 'Joghurt mit Gurke und Minze',
    faLatin: 'Mast-o Khiar',
  },
  cuisine: 'persian',
  slots: ['snack'],
  items: [
    {
      ingredientId: 'yoghurt-3-5',
      grams: 360,
      raw: true,
    },
    {
      ingredientId: 'cucumber',
      grams: 140,
      raw: true,
    },
    {
      ingredientId: 'raisins',
      grams: 30,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'dried-mint',
      grams: 1,
    },
    {
      ingredientId: 'salt',
      grams: 1,
    },
  ],
  steps: [
    'Grate or finely dice {cucumber} and squeeze out some of its water.',
    'Stir it into {yoghurt-3-5} with {dried-mint} and {salt}.',
    'Chill for a few minutes. Put {raisins} in a small bowl; everyone takes what they like.',
    'Keep covered in the fridge, at 7 °C or colder, and eat by the next day.',
  ],
  minutes: {
    active: 5,
    total: 5,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
