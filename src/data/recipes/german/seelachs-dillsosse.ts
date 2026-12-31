import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'seelachs-dillsosse',
  title: {
    en: 'Saithe in dill sauce, potatoes',
    de: 'Seelachs in Dillsoße',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 620,
    },
    {
      ingredientId: 'saithe-frozen',
      grams: 390,
    },
    {
      ingredientId: 'milk-1-5',
      grams: 200,
    },
    {
      ingredientId: 'carrot',
      grams: 150,
    },
    {
      ingredientId: 'butter',
      grams: 22,
    },
    {
      ingredientId: 'dill',
      grams: 20,
    },
    {
      ingredientId: 'cornstarch',
      grams: 15,
    },
    {
      ingredientId: 'lemon',
      grams: 15,
    },
    {
      ingredientId: 'mustard',
      grams: 10,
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
    'Peel the potatoes and carrots, cut both small and boil {potato-waxy} and {carrot} with {salt:0.5} for about 15 minutes until soft.',
    'Melt {butter} in a wide pan, stir {cornstarch} into a little cold milk, then add it with the rest of the {milk-1-5} and simmer for 2 minutes, stirring.',
    'Stir in {mustard}, the juice of {lemon}, {black-pepper} and {salt:0.5} and simmer for 1 minute more.',
    'Lay in {saithe-frozen}, cover and simmer gently for 8 to 10 minutes, until the fish is opaque all through and flakes easily.',
    'Chop {dill}, stir it into the sauce and let it simmer for 1 minute. Serve with the potatoes and carrots.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 15,
    total: 25,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
