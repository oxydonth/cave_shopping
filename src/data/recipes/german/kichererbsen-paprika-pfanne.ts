import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kichererbsen-paprika-pfanne',
  title: {
    en: 'Chickpea and pepper pan with bread',
    de: 'Kichererbsen-Paprika-Pfanne mit Brot',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chickpeas-can',
      grams: 400,
    },
    {
      ingredientId: 'bell-pepper',
      grams: 300,
    },
    {
      ingredientId: 'chopped-tomatoes',
      grams: 200,
    },
    {
      ingredientId: 'wholemeal-bread',
      grams: 160,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 100,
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
      ingredientId: 'sweet-paprika',
      grams: 4,
    },
    {
      ingredientId: 'cumin',
      grams: 2,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Cut the peppers into strips, dice the onion and crush the garlic. Rinse the chickpeas.',
    'Fry {onion} and {bell-pepper} in {rapeseed-oil} for 6 minutes. Add {garlic}, {sweet-paprika} and {cumin} for 1 minute.',
    'Add {chopped-tomatoes}, {chickpeas-can}, {salt} (more to taste) and {black-pepper}. Simmer for about 8 minutes until thick.',
    'Put {wholemeal-bread} on a plate at the table; everyone takes what they like.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 20,
    total: 25,
  },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
