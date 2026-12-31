import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'nudeln-bohnen-tomatensosse',
  title: {
    en: 'Pasta with white beans in tomato sauce',
    de: 'Nudeln mit weißen Bohnen in Tomatensoße',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chopped-tomatoes',
      grams: 400,
    },
    {
      ingredientId: 'white-beans-can',
      grams: 240,
    },
    {
      ingredientId: 'short-pasta',
      grams: 160,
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
    'Dice the onion and crush the garlic.',
    'Fry {onion} in {rapeseed-oil} until soft, add {garlic} and {tomato-paste} and fry for 1 minute.',
    'Add {chopped-tomatoes}, {oregano}, {black-pepper} and {salt:0.5} (more to taste) and simmer for about 8 minutes.',
    'Meanwhile boil {short-pasta} in water with {salt:0.5} (more to taste) as long as the pack says, then drain.',
    'Add {white-beans-can}, rinsed, to the sauce and simmer for 3 minutes. Serve over the pasta.',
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
