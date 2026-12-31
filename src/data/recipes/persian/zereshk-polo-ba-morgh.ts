import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'zereshk-polo-ba-morgh',
  title: {
    en: 'Barberry rice with chicken',
    de: 'Berberitzenreis mit Hähnchen',
    faLatin: 'Zereshk Polo ba Morgh',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chicken-thigh',
      grams: 300,
      group: 'main',
    },
    {
      ingredientId: 'basmati-rice',
      grams: 150,
      group: 'rice',
    },
    {
      ingredientId: 'cucumber',
      grams: 150,
      raw: true,
      plate: true,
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
      ingredientId: 'tomato-paste',
      grams: 25,
      group: 'main',
    },
    {
      ingredientId: 'barberries',
      grams: 20,
      group: 'main',
    },
    {
      ingredientId: 'garlic',
      grams: 8,
      group: 'main',
    },
    {
      ingredientId: 'sugar',
      grams: 6,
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
    {
      ingredientId: 'saffron',
      grams: 0.2,
      group: 'main',
    },
  ],
  steps: [
    'Rinse {basmati-rice} until the water runs almost clear, then soak it in salted water with {salt:0.25} (more to taste) for 30 minutes. Do the chopping in that time.',
    'Do not wash the chicken. Use a separate board and knife for it, and wash them and your hands afterwards.',
    'Fry {onion}, in half rings, in {rapeseed-oil:0.4} until golden, add {turmeric} and {garlic}, then brown {chicken-thigh} all round.',
    'Stir in {tomato-paste}, fry it for 1 minute, add a cup of hot water, {black-pepper} and {salt:0.5}. Cover and braise for about 35 minutes, until the chicken has had 70 °C in the centre for 2 minutes, with no pink and clear juices.',
    'Crush {saffron} and soak it in two spoonfuls of hot water.',
    'Bring plenty of water with {salt:0.25} (more to taste) to the boil, add the drained rice and boil for 5 to 7 minutes, until soft outside but firm inside. Drain.',
    'Put {rapeseed-oil:0.4} in a non-stick pot, add the rice in a heap, pour the saffron water over part of it, wrap the lid in a cloth and steam on the lowest heat for about 30 minutes.',
    'Just before serving, rinse {barberries} and fry them with {sugar} in {rapeseed-oil:0.2} on low heat for 1 minute only, then scatter them over the rice.',
    'Slice {cucumber} into its own bowl at the table; everyone takes what they like. Share the rice crust in the same way as the rice, and serve the chicken with its sauce. Keep leftover cucumber apart in the fridge and eat it cold.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. Chill the chicken within 2 hours too.',
  ],
  minutes: { active: 35, total: 90 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
