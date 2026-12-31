import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'thunfisch-tomaten-nudeln',
  title: {
    en: 'Pasta with tuna and tomato sauce',
    de: 'Nudeln mit Thunfisch-Tomatensoße',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chopped-tomatoes',
      grams: 400,
    },
    {
      ingredientId: 'tuna-can',
      grams: 200,
    },
    {
      ingredientId: 'short-pasta',
      grams: 180,
    },
    {
      ingredientId: 'carrot',
      grams: 100,
    },
    {
      ingredientId: 'onion',
      grams: 80,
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
      ingredientId: 'garlic',
      grams: 8,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'oregano',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Dice the onion and carrot finely and crush the garlic. Bring salted water for the pasta to the boil with {salt:0.5}.',
    'Fry {onion} and {carrot} in {rapeseed-oil} for 5 minutes, add {garlic} and {tomato-paste} and fry for 1 minute.',
    'Add {chopped-tomatoes}, {oregano}, {black-pepper} and {salt:0.5} and simmer for about 10 minutes.',
    'Meanwhile boil {short-pasta} as long as the pack says, then drain.',
    'Drain {tuna-can}, add it to the sauce and simmer for 2 minutes. Serve over the pasta.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 15,
    total: 25,
  },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
