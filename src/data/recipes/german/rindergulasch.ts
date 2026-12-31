import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'rindergulasch',
  title: {
    en: 'Beef goulash with noodles',
    de: 'Rindergulasch mit Nudeln',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'beef-stewing',
      grams: 300,
    },
    {
      ingredientId: 'onion',
      grams: 300,
    },
    {
      ingredientId: 'bell-pepper',
      grams: 200,
    },
    {
      ingredientId: 'short-pasta',
      grams: 150,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 30,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 18,
    },
    {
      ingredientId: 'sweet-paprika',
      grams: 8,
    },
    {
      ingredientId: 'salt',
      grams: 3,
    },
    {
      ingredientId: 'caraway',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Cut the onion into dice and the peppers into strips.',
    'Brown {beef-stewing} in cubes in {rapeseed-oil} in a heavy pot, in two batches, and take it out.',
    'Fry {onion} in the same pot for 10 minutes until soft, add {sweet-paprika}, {tomato-paste} and {caraway} and stir for a moment on low heat.',
    'Return the meat, add hot water to just cover, {salt:0.75} and {black-pepper}, cover and simmer gently for 110 minutes.',
    'Add {bell-pepper} and simmer for 20 minutes more, until the meat falls apart.',
    'Boil {short-pasta} in salted water with {salt:0.25} (more to taste) as long as the pack says, drain and serve with the goulash.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: { active: 30, total: 160 },
  leftovers: {
    days: 3,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
