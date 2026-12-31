import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'gemuesesticks-kraeuterquark',
  title: {
    en: 'Vegetable sticks with herb quark',
    de: 'Gemüsesticks mit Kräuterquark',
  },
  cuisine: 'german',
  slots: ['snack'],
  items: [
    {
      ingredientId: 'quark-low-fat',
      grams: 250,
      raw: true,
    },
    {
      ingredientId: 'carrot',
      grams: 150,
      raw: true,
    },
    {
      ingredientId: 'kohlrabi',
      grams: 100,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'bell-pepper',
      grams: 80,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'chives',
      grams: 10,
      raw: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 10,
    },
    {
      ingredientId: 'salt',
      grams: 1,
    },
  ],
  steps: [
    'Chop {chives} and stir them into {quark-low-fat} with {rapeseed-oil} and {salt}.',
    'Cut {carrot} into sticks and lay them on two plates.',
    'Cut {kohlrabi} and {bell-pepper} into sticks and put them in separate small bowls; everyone takes what they like.',
    'Keep the quark and vegetables covered in the fridge, at 7 °C or colder, and eat by the next day.',
  ],
  minutes: {
    active: 10,
    total: 10,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
