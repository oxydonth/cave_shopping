import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'khoresh-gheymeh',
  title: {
    en: 'Split pea and beef stew with oven chips and rice',
    de: 'Rindfleisch-Schälerbsen-Schmortopf mit Reis',
    faLatin: 'Khoresh-e Gheymeh',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 250,
      plate: true,
    },
    {
      ingredientId: 'beef-stewing',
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
      ingredientId: 'yellow-split-peas-dry',
      grams: 60,
      group: 'main',
    },
    {
      ingredientId: 'tomato-paste',
      grams: 40,
      group: 'main',
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 26,
      group: 'main',
    },
    {
      ingredientId: 'dried-lime',
      grams: 10,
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
      ingredientId: 'cinnamon',
      grams: 1,
      group: 'main',
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
      group: 'main',
    },
    {
      ingredientId: 'saffron',
      grams: 0.1,
      group: 'main',
    },
  ],
  steps: [
    'Dice {onion} and fry it in {rapeseed-oil:0.3} until golden. Add {garlic} and {turmeric}, then {beef-stewing} in small cubes and brown all round.',
    'Add {tomato-paste}, fry it for 2 minutes, then add hot water to just cover, {dried-lime} pierced, {cinnamon}, {black-pepper} and {salt:0.25} (more to taste). Cover and simmer gently for 75 minutes. Lamb is the classic choice.',
    'Rinse {yellow-split-peas-dry}, add them and simmer for about 45 minutes more, until the peas are soft but whole and the meat falls apart.',
    'While the stew simmers, rinse {basmati-rice}, boil it in salted water with {salt:0.25} (more to taste) for 7 minutes, drain, and steam it with {rapeseed-oil:0.3} under a cloth-wrapped lid on low heat for 30 minutes. Pour {saffron}, crushed in hot water, over part of the rice.',
    'Heat the oven to 220 °C. Cut {potato-waxy} into thin sticks, coat them with {rapeseed-oil:0.4} and {salt:0.25}, bake on a tray for about 30 minutes, turning once, until crisp. Serve them in their own bowl at the table.',
    'Serve the stew and rice, and share the rice crust in the same way as the rice.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. Stew: into the fridge within 2 hours; reheat until it simmers.',
  ],
  minutes: { active: 30, total: 150 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
