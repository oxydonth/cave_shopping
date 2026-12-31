import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kichererbsen-spinat-eier',
  title: {
    en: 'Chickpea and spinach pan with eggs',
    de: 'Kichererbsen-Spinat-Pfanne mit Ei',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chickpeas-can',
      grams: 400,
    },
    {
      ingredientId: 'spinach',
      grams: 300,
    },
    {
      ingredientId: 'egg',
      grams: 220,
    },
    {
      ingredientId: 'chopped-tomatoes',
      grams: 200,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 24,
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
      ingredientId: 'cumin',
      grams: 2,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Dice the onion, crush the garlic, wash the spinach and rinse the chickpeas.',
    'Fry {onion} in {rapeseed-oil} for 4 minutes, add {garlic} and {cumin} for 1 minute.',
    'Add {chopped-tomatoes}, {spinach}, {chickpeas-can}, {salt} (more to taste) and {black-pepper}. Cover and simmer for 3 minutes until the spinach wilts, then boil uncovered for about 4 minutes, until most of the liquid has gone.',
    'Make four hollows, break {egg} into them, cover and cook for about 6 minutes, until whites and yolks are set all the way through.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 20,
    total: 25,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
