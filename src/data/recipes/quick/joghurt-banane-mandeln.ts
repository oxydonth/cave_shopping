import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'joghurt-banane-mandeln',
  title: {
    en: 'Yoghurt with banana and almonds',
    de: 'Joghurt mit Banane und Mandeln',
  },
  cuisine: 'other',
  slots: ['breakfast', 'snack'],
  items: [
    {
      ingredientId: 'yoghurt-3-5',
      grams: 500,
      raw: true,
    },
    {
      ingredientId: 'banana',
      grams: 240,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'almonds',
      grams: 40,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'honey',
      grams: 10,
    },
  ],
  steps: [
    'Divide {yoghurt-3-5} between two bowls and drizzle with {honey}.',
    'Slice {banana} into its own small bowl and put {almonds} in another; everyone takes what they like.',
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
