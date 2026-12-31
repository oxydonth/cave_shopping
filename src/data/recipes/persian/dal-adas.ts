import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'dal-adas',
  title: {
    en: 'Red lentil and potato stew with rice',
    de: 'Rote-Linsen-Kartoffel-Topf mit Reis',
    faLatin: 'Dal Adas',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 200,
      group: 'main',
    },
    {
      ingredientId: 'onion',
      grams: 150,
      group: 'main',
    },
    {
      ingredientId: 'red-lentils-dry',
      grams: 130,
      group: 'main',
    },
    {
      ingredientId: 'basmati-rice',
      grams: 110,
      group: 'rice',
    },
    {
      ingredientId: 'tomato-paste',
      grams: 30,
      group: 'main',
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 22,
      group: 'main',
    },
    {
      ingredientId: 'lemon',
      grams: 20,
      group: 'main',
    },
    {
      ingredientId: 'garlic',
      grams: 8,
      group: 'main',
    },
    {
      ingredientId: 'salt',
      grams: 4,
      group: 'main',
    },
    {
      ingredientId: 'turmeric',
      grams: 1.5,
      group: 'main',
    },
    {
      ingredientId: 'cumin',
      grams: 1,
      group: 'main',
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
      group: 'main',
    },
  ],
  steps: [
    'Rinse {basmati-rice}, put it in a pot with {salt:0.25} (more to taste) and water one finger width above it, boil until the water has sunk in, then cover tightly and cook on the lowest heat for 20 to 25 minutes.',
    'Fry {onion}, chopped, in {rapeseed-oil} until golden, add {garlic}, {turmeric}, {cumin} and {tomato-paste} and fry for 1 minute.',
    'Add {red-lentils-dry}, rinsed, {potato-waxy} in small cubes, {black-pepper}, {salt:0.75} and hot water to two finger widths above. Simmer for about 15 minutes, stirring, until soft and thick.',
    'Stir in the juice of {lemon} and simmer for 2 minutes more. Tamarind is the classic choice for the sourness.',
    'Serve the stew over or beside the rice.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. Stew: into the fridge within 2 hours; reheat until it simmers.',
  ],
  minutes: { active: 15, total: 30 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
