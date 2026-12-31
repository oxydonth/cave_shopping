import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'adasi',
  title: {
    en: 'Lentil pot with cumin, flatbread',
    de: 'Persischer Linsentopf',
    faLatin: 'Adasi',
  },
  cuisine: 'persian',
  slots: ['breakfast', 'lunch'],
  items: [
    {
      ingredientId: 'brown-lentils-dry',
      grams: 130,
    },
    {
      ingredientId: 'potato-floury',
      grams: 120,
    },
    {
      ingredientId: 'onion',
      grams: 120,
    },
    {
      ingredientId: 'flatbread',
      grams: 120,
      plate: true,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 15,
    },
    {
      ingredientId: 'lemon',
      grams: 15,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 14,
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
      ingredientId: 'turmeric',
      grams: 1.5,
    },
  ],
  steps: [
    'Rinse {brown-lentils-dry}. Fry {onion} in {rapeseed-oil} until golden, then add {turmeric}, {cumin} and {tomato-paste} for 1 minute.',
    'Add the lentils, {potato-floury} in small cubes, {salt} and hot water to two finger widths above. Simmer covered for about 35 minutes, stirring now and then, until the lentils break and the pot is creamy.',
    'Put {lemon} wedges in a small bowl and {flatbread} on a plate at the table; everyone takes what they like.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 10,
    total: 45,
  },
  leftovers: {
    days: 3,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
