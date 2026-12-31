import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'ash-reshteh',
  title: {
    en: 'Noodle, bean and herb soup',
    de: 'Nudelsuppe mit Bohnen und Kräutern',
    faLatin: 'Ash-e Reshteh',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'spinach-frozen',
      grams: 250,
    },
    {
      ingredientId: 'chickpeas-can',
      grams: 150,
    },
    {
      ingredientId: 'onion',
      grams: 150,
    },
    {
      ingredientId: 'kidney-beans-can',
      grams: 120,
    },
    {
      ingredientId: 'leek',
      grams: 100,
    },
    {
      ingredientId: 'reshteh',
      grams: 90,
    },
    {
      ingredientId: 'kashk',
      grams: 80,
      plate: true,
    },
    {
      ingredientId: 'parsley',
      grams: 60,
    },
    {
      ingredientId: 'brown-lentils-dry',
      grams: 50,
    },
    {
      ingredientId: 'coriander-leaf',
      grams: 40,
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
      ingredientId: 'dried-mint',
      grams: 3,
    },
    {
      ingredientId: 'turmeric',
      grams: 1.5,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Dice the onion, slice the leek and chop the parsley and coriander. Rinse the chickpeas and beans.',
    'Fry {onion} in {rapeseed-oil:0.5} until golden, add {turmeric}, {leek} and {brown-lentils-dry} with plenty of hot water and simmer covered for 30 minutes.',
    'Add {chickpeas-can}, {kidney-beans-can}, {spinach-frozen}, {parsley} and {coriander-leaf}, {black-pepper} and {salt:0.5} and simmer for 20 minutes.',
    'Break {reshteh} into the soup and simmer for about 10 minutes, stirring, until the noodles are soft and the soup is thick. Reshteh is salty, so taste before adding {salt:0.5}.',
    'Fry {garlic} in {rapeseed-oil:0.5} until golden, add {dried-mint} for a few seconds and take off at once so that it does not burn. Spoon it over the soup.',
    'Simmer {kashk} with a little water in its own small pan for 5 minutes, stirring. Serve it in a small bowl at the table.',
    'Leftovers: cool the soup in shallow boxes and get it into the fridge within 2 hours, at 7 °C or colder. Keep hot food at 60 °C or more. Reheat until it bubbles. Heat leftover kashk again for 5 minutes.',
  ],
  minutes: {
    active: 35,
    total: 90,
  },
  leftovers: {
    days: 2,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
