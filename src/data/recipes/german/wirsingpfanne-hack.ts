import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'wirsingpfanne-hack',
  title: {
    en: 'Savoy cabbage and mince pan',
    de: 'Wirsingpfanne mit Hackfleisch',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'savoy-cabbage',
      grams: 450,
    },
    {
      ingredientId: 'potato-waxy',
      grams: 450,
    },
    {
      ingredientId: 'beef-mince',
      grams: 250,
    },
    {
      ingredientId: 'onion',
      grams: 100,
    },
    {
      ingredientId: 'sour-cream',
      grams: 80,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 12,
    },
    {
      ingredientId: 'mustard',
      grams: 10,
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
    'Cut the cabbage into strips, the potatoes into small cubes and dice the onion. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Fry {beef-mince} with {onion} in {rapeseed-oil} in a large pan, breaking it up, until no pink is left.',
    'Add {potato-waxy}, {caraway}, {salt} and a cup of water, cover and cook for 10 minutes.',
    'Add {savoy-cabbage}, cover and simmer for about 12 minutes until tender and the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear.',
    'Stir in {sour-cream}, {mustard} and {black-pepper} and simmer for 1 minute.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 25,
    total: 45,
  },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
