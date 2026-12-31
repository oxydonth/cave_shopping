import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'linseneintopf',
  title: {
    en: 'Lentil stew with root vegetables',
    de: 'Linseneintopf',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 250,
    },
    {
      ingredientId: 'carrot',
      grams: 150,
    },
    {
      ingredientId: 'brown-lentils-dry',
      grams: 140,
    },
    {
      ingredientId: 'leek',
      grams: 100,
    },
    {
      ingredientId: 'mixed-rye-bread',
      grams: 100,
      plate: true,
    },
    {
      ingredientId: 'celeriac',
      grams: 80,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 20,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 20,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 20,
    },
    {
      ingredientId: 'mustard',
      grams: 10,
    },
    {
      ingredientId: 'salt',
      grams: 6,
    },
    {
      ingredientId: 'marjoram',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
    {
      ingredientId: 'bay-leaf',
      grams: 0.5,
    },
  ],
  steps: [
    'Cut the potatoes, carrots and celeriac into small cubes, the leek into rings and dice the onion.',
    'Fry {onion}, {carrot} and {celeriac} in {rapeseed-oil} for 5 minutes, add {tomato-paste} and fry for 1 minute.',
    'Add {brown-lentils-dry}, rinsed, {bay-leaf}, {marjoram}, {salt:0.25} and plenty of hot water. Simmer covered for 20 minutes.',
    'Add {potato-waxy} and {leek} and simmer for about 20 minutes more, until lentils and potatoes are soft.',
    'Season with {wine-vinegar}, {mustard}, {black-pepper} and {salt:0.75}, and take out the bay leaf.',
    'Put {mixed-rye-bread} on a plate at the table; everyone takes what they like.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 20,
    total: 50,
  },
  leftovers: {
    days: 3,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
