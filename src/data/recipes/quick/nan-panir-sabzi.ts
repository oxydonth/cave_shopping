import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'nan-panir-sabzi',
  title: {
    en: 'Flatbread with white cheese and herbs',
    de: 'Fladenbrot mit Salzlakenkäse und Kräutern',
    faLatin: 'Nan-o Panir-o Sabzi',
  },
  cuisine: 'persian',
  slots: ['breakfast', 'lunch', 'snack'],
  items: [
    {
      ingredientId: 'cucumber',
      grams: 200,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'flatbread',
      grams: 160,
    },
    {
      ingredientId: 'tomato',
      grams: 150,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'feta',
      grams: 100,
      raw: true,
    },
    {
      ingredientId: 'radish',
      grams: 60,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'walnuts',
      grams: 20,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'mint',
      grams: 10,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'parsley',
      grams: 10,
      raw: true,
    },
  ],
  steps: [
    'Wash the herbs well and shake them dry.',
    'Crumble {feta} and chop {parsley}; mix them on a small dish.',
    'Put {cucumber}, {tomato}, {radish}, {mint} and {walnuts} in separate small bowls; everyone takes what they like.',
    'Serve with {flatbread}, torn into pieces, to wrap the cheese in.',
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
