import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'tahchin-morgh',
  title: {
    en: 'Baked saffron rice cake with chicken',
    de: 'Safranreiskuchen mit Hähnchen',
    faLatin: 'Tahchin-e Morgh',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chicken-breast',
      grams: 250,
    },
    {
      ingredientId: 'yoghurt-3-5',
      grams: 180,
    },
    {
      ingredientId: 'basmati-rice',
      grams: 150,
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
    },
    {
      ingredientId: 'egg',
      grams: 110,
    },
    {
      ingredientId: 'tomato',
      grams: 100,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 22,
    },
    {
      ingredientId: 'barberries',
      grams: 12,
      plate: true,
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
      ingredientId: 'turmeric',
      grams: 1.5,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
    {
      ingredientId: 'saffron',
      grams: 0.3,
    },
  ],
  steps: [
    'Rinse {basmati-rice} until the water runs almost clear, then soak it in salted water with {salt:0.25} (more to taste) for 30 minutes. Do the chopping in that time.',
    'Do not wash the chicken. Use a separate board and knife for it, and wash them and your hands afterwards.',
    'Fry {onion}, in half rings, in {rapeseed-oil:0.5} until golden, add {garlic} and {turmeric}, then {chicken-breast} in strips, {black-pepper} and {salt:0.5}. Cook covered for about 20 minutes until the centre has had 70 °C for 2 minutes, with no pink and clear juices.',
    'Bring plenty of water with {salt:0.25} (more to taste) to the boil, add the drained rice and boil for 5 to 7 minutes, until soft outside but firm inside. Drain.',
    'Heat the oven to 200 °C. Stir {yoghurt-3-5}, {egg} and {saffron} crushed in hot water into a sauce, then mix in two thirds of the rice.',
    'Brush a lidded oven dish with {rapeseed-oil:0.5}. Press in the yoghurt rice, add the chicken, cover with the plain rice and press down.',
    'Bake covered for about 60 minutes, until the bottom is golden and the egg is set all the way through. Rest 5 minutes, then turn out.',
    'Fry {barberries} with a few drops of water for 1 minute and serve them in a small bowl at the table.',
    'Slice {cucumber} and {tomato} into separate small bowls; everyone takes what they like. Share the crust in the same way as the rice. Keep leftover cucumber and tomato apart in the fridge and eat it cold.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour.',
  ],
  minutes: { active: 35, total: 120 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
