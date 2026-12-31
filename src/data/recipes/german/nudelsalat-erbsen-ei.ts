import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'nudelsalat-erbsen-ei',
  title: {
    en: 'Pasta salad with peas and egg',
    de: 'Nudelsalat mit Erbsen und Ei',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'peas-frozen',
      grams: 200,
    },
    {
      ingredientId: 'short-pasta',
      grams: 170,
    },
    {
      ingredientId: 'egg',
      grams: 165,
      plate: true,
    },
    {
      ingredientId: 'yoghurt-3-5',
      grams: 150,
      raw: true,
    },
    {
      ingredientId: 'carrot',
      grams: 100,
    },
    {
      ingredientId: 'gherkins',
      grams: 100,
      plate: true,
    },
    {
      ingredientId: 'mustard',
      grams: 15,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 15,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 10,
    },
    {
      ingredientId: 'chives',
      grams: 10,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Dice the carrots. Boil {short-pasta} in salted water with {salt:0.5} and add {carrot} and {peas-frozen} for the last 4 minutes. Drain and cool under cold water.',
    'Meanwhile boil {egg} for 10 minutes, until set all the way through, cool, chop and put it in a small bowl.',
    'Stir {yoghurt-3-5}, {mustard}, {rapeseed-oil}, {wine-vinegar}, {black-pepper} and {salt:0.5} into a dressing.',
    'Mix the pasta and vegetables with the dressing.',
    'Put {gherkins} and {chives} in separate small bowls and serve them with the egg at the table; everyone takes what they like.',
    'Keep the salad in a closed box in the fridge, at 7 °C or colder, and put it back within 2 hours after serving.',
  ],
  minutes: {
    active: 20,
    total: 25,
  },
  leftovers: {
    days: 2,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
