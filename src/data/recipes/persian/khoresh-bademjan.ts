import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'khoresh-bademjan',
  title: {
    en: 'Aubergine and beef stew, rice',
    de: 'Auberginen-Rindfleisch-Schmortopf',
    faLatin: 'Khoresh-e Bademjan',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'aubergine',
      grams: 400,
      group: 'main',
    },
    {
      ingredientId: 'beef-stewing',
      grams: 220,
      group: 'main',
    },
    {
      ingredientId: 'chopped-tomatoes',
      grams: 200,
      group: 'main',
    },
    {
      ingredientId: 'onion',
      grams: 150,
      group: 'main',
    },
    {
      ingredientId: 'basmati-rice',
      grams: 130,
      group: 'rice',
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 32,
      group: 'main',
    },
    {
      ingredientId: 'tomato-paste',
      grams: 30,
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
      ingredientId: 'black-pepper',
      grams: 0.5,
      group: 'main',
    },
  ],
  steps: [
    'Heat the oven to 220 °C. Cut {aubergine} into thick slices, brush them with {rapeseed-oil:0.5}, salt lightly with {salt:0.25} and bake for 25 minutes, turning once, until soft and golden.',
    'Fry {onion}, in half rings, in {rapeseed-oil:0.25} until golden, add {garlic} and {turmeric}, then {beef-stewing} in cubes and brown well.',
    'Add {tomato-paste} and fry for 2 minutes, then {chopped-tomatoes}, {black-pepper}, {salt:0.25} (more to taste) and hot water to just cover. Cover and simmer for 120 minutes until the meat falls apart. Lamb is the classic choice.',
    'Stir in the juice of {lemon}, lay the aubergine on top and simmer for 15 minutes more without stirring much.',
    'While the stew simmers, rinse {basmati-rice}, boil it in salted water with {salt:0.25} (more to taste) for 7 minutes, drain, and steam it with {rapeseed-oil:0.25} under a cloth-wrapped lid on low heat for 30 minutes.',
    'Serve the stew beside the rice and share the rice crust in the same way as the rice.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. Stew: into the fridge within 2 hours; reheat until it simmers.',
  ],
  minutes: { active: 30, total: 150 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
