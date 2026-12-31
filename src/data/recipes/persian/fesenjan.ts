import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'fesenjan',
  title: {
    en: 'Chicken in walnut and pomegranate sauce, rice',
    de: 'Hähnchen in Walnuss-Granatapfel-Soße',
    faLatin: 'Fesenjan',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chicken-thigh',
      grams: 250,
      group: 'main',
    },
    {
      ingredientId: 'onion',
      grams: 150,
      group: 'main',
    },
    {
      ingredientId: 'basmati-rice',
      grams: 120,
      group: 'rice',
    },
    {
      ingredientId: 'walnuts',
      grams: 80,
      group: 'main',
    },
    {
      ingredientId: 'pomegranate-molasses',
      grams: 50,
      group: 'main',
    },
    {
      ingredientId: 'rapeseed-oil',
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
    'Grind {walnuts} finely and toast them in a dry heavy pot on low heat for 3 minutes, stirring.',
    'Add cold water to cover, bring to a simmer and cook on the lowest heat, covered, for 45 minutes, stirring often so it does not catch.',
    'Do not wash the chicken. Use a separate board and knife for it, and wash them and your hands afterwards.',
    'Fry {onion}, chopped, in {rapeseed-oil:0.5} until golden, add {turmeric} and {garlic}, then brown {chicken-thigh} in pieces.',
    'Add the chicken, {pomegranate-molasses}, {black-pepper} and {salt:0.5} to the walnuts. Simmer covered for about 40 minutes, until the chicken has had 70 °C for 2 minutes with no pink and clear juices, and the sauce is thick and dark.',
    'While the stew simmers, rinse {basmati-rice}, boil it in salted water with {salt:0.25} (more to taste) for 7 minutes, drain, and steam it with {rapeseed-oil:0.5} under a cloth-wrapped lid on low heat for 30 minutes.',
    'Taste the sauce: it should be sweet and sour. Crush {saffron}, soak it in hot water and pour it over part of the rice. Share the rice crust in the same way as the rice.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. Chill the sauce within 2 hours; reheat until it simmers.',
  ],
  minutes: { active: 25, total: 120 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
