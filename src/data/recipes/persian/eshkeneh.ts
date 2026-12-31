import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'eshkeneh',
  title: {
    en: 'Onion, fenugreek and egg soup with bread',
    de: 'Zwiebel-Eier-Suppe mit Brot',
    faLatin: 'Eshkeneh',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'onion',
      grams: 300,
    },
    {
      ingredientId: 'potato-waxy',
      grams: 300,
    },
    {
      ingredientId: 'egg',
      grams: 220,
    },
    {
      ingredientId: 'flatbread',
      grams: 160,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 24,
    },
    {
      ingredientId: 'wheat-flour',
      grams: 15,
    },
    {
      ingredientId: 'lemon',
      grams: 15,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'dried-fenugreek-leaf',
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
    'Fry {onion} in thin rings in {rapeseed-oil} over medium heat until soft and golden.',
    'Add {turmeric}, {dried-fenugreek-leaf} and {wheat-flour} and fry for 1 minute, stirring.',
    'Pour in about four cups of hot water, stirring, add {potato-waxy} in small cubes, {salt} and {black-pepper} and simmer for about 12 minutes until soft.',
    'Break {egg} into the soup and leave it to simmer gently, without stirring, until the eggs are set all the way through.',
    'Put {lemon} wedges in a small bowl and {flatbread} on a plate at the table; everyone takes what they like.',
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
