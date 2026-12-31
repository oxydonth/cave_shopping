import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'joojeh-kabab',
  title: {
    en: 'Saffron chicken skewers with rice and grilled tomato',
    de: 'Safran-Hähnchenspieße mit Reis',
    faLatin: 'Joojeh Kabab',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chicken-breast',
      grams: 350,
      group: 'main',
    },
    {
      ingredientId: 'tomato',
      grams: 250,
      plate: true,
    },
    {
      ingredientId: 'basmati-rice',
      grams: 150,
      group: 'rice',
    },
    {
      ingredientId: 'onion',
      grams: 150,
      group: 'main',
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 26,
      group: 'main',
    },
    {
      ingredientId: 'lemon',
      grams: 25,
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
      ingredientId: 'saffron',
      grams: 0.2,
      group: 'main',
    },
  ],
  steps: [
    'Do not wash the chicken. Use a separate board and knife for it, and wash them and your hands afterwards.',
    'For the marinade, which is grilled along with the meat, grate {onion:0.5} and stir it with {lemon}, {garlic}, {saffron} crushed in hot water, {rapeseed-oil:0.5} and {salt:0.5}. Turn {chicken-breast} in large cubes in it, then cover and chill (see above).',
    'Rinse {basmati-rice}, then soak it in water with {salt:0.25} (more to taste) while you thread the chicken and {onion:0.5} in wedges onto skewers. Throw away the leftover marinade.',
    'Boil the drained rice in plenty of water with {salt:0.25} (more to taste) for 5 to 7 minutes, drain, put {rapeseed-oil:0.25} in the pot, add the rice and steam it under a cloth-wrapped lid on low heat for about 30 minutes.',
    'Grill the skewers on a tray close to the oven grill, turning, for 12 to 15 minutes, until the centre has had 70 °C for 2 minutes, with no pink and clear juices.',
    'Halve {tomato} onto a second tray, brush with {rapeseed-oil:0.25} using a clean brush and grill until soft and browned. Serve them on a plate at the table beside the rice and skewers.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. Chill the chicken within 2 hours too.',
  ],
  prepAhead: {
    hours: 4,
    text: 'Marinate the chicken in the fridge for at least 4 hours, or overnight.',
  },
  minutes: { active: 25, total: 75 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
