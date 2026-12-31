import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kakao-banane',
  title: {
    en: 'Banana cocoa milk',
    de: 'Bananen-Kakao',
  },
  cuisine: 'german',
  slots: ['snack'],
  items: [
    {
      ingredientId: 'milk-1-5',
      grams: 400,
      raw: true,
    },
    {
      ingredientId: 'banana',
      grams: 200,
      raw: true,
    },
    {
      ingredientId: 'cocoa',
      grams: 15,
    },
  ],
  steps: ['Blend {milk-1-5}, {banana} and {cocoa} until smooth. Drink cold, straight away.'],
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
