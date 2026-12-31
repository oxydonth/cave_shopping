import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'omlet-gojeh-farangi',
  title: {
    en: 'Tomato omelette, flatbread',
    de: 'Tomatenomelett mit Fladenbrot',
    faLatin: 'Omlet-e Gojeh Farangi',
  },
  cuisine: 'persian',
  slots: ['breakfast', 'lunch', 'dinner'],
  items: [
    {
      ingredientId: 'tomato',
      grams: 400,
    },
    {
      ingredientId: 'egg',
      grams: 220,
    },
    {
      ingredientId: 'flatbread',
      grams: 220,
    },
    {
      ingredientId: 'radish',
      grams: 60,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 20,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 20,
    },
    {
      ingredientId: 'salt',
      grams: 3,
    },
    {
      ingredientId: 'turmeric',
      grams: 0.5,
    },
  ],
  steps: [
    'Dice the tomatoes.',
    'Fry {tomato} in {rapeseed-oil} for about 6 minutes, add {tomato-paste}, {turmeric} and {salt} and cook until thick.',
    'Crack {egg} into the pan, stir gently and cook until the egg is set all the way through.',
    'Put {radish} in a small bowl at the table and serve the omelette from the pan with {flatbread}.',
  ],
  minutes: {
    active: 15,
    total: 15,
  },
  leftovers: {
    days: 0,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
