import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'estamboli-polo',
  title: {
    en: 'Tomato rice with potato and mince',
    de: 'Tomatenreis mit Kartoffeln und Hack',
    faLatin: 'Estamboli Polo',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chopped-tomatoes',
      grams: 300,
    },
    {
      ingredientId: 'potato-waxy',
      grams: 250,
    },
    {
      ingredientId: 'onion',
      grams: 150,
    },
    {
      ingredientId: 'basmati-rice',
      grams: 140,
    },
    {
      ingredientId: 'beef-mince',
      grams: 140,
    },
    {
      ingredientId: 'cucumber',
      grams: 100,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 20,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 20,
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
  ],
  steps: [
    'Rinse {basmati-rice} until the water runs almost clear. Cut the potatoes into small cubes and dice the onion.',
    'Fry {onion} in {rapeseed-oil} until golden, add {garlic} and {turmeric}, then {beef-mince}. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Fry the mince until no pink is left, stir in {tomato-paste} and fry for 2 minutes.',
    'Add {potato-waxy}, {chopped-tomatoes}, {black-pepper} and {salt} (more to taste) and simmer for 10 minutes.',
    'Add the drained rice and hot water to one finger width above it. Boil until the water has sunk into the rice.',
    'Cover with a cloth-wrapped lid and steam on the lowest heat for about 25 minutes, until the rice and potatoes are soft and the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear.',
    'Slice {cucumber} into its own bowl at the table; everyone takes what they like. Keep leftover cucumber apart in the fridge and eat it cold.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour.',
  ],
  minutes: { active: 25, total: 60 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
