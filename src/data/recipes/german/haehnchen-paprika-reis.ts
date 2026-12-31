import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'haehnchen-paprika-reis',
  title: {
    en: 'Chicken and pepper rice pan',
    de: 'Reispfanne mit Hähnchen und Paprika',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chicken-breast',
      grams: 300,
    },
    {
      ingredientId: 'bell-pepper',
      grams: 300,
    },
    {
      ingredientId: 'chopped-tomatoes',
      grams: 200,
    },
    {
      ingredientId: 'parboiled-rice',
      grams: 140,
    },
    {
      ingredientId: 'onion',
      grams: 100,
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
      ingredientId: 'sweet-paprika',
      grams: 4,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Cut the peppers into strips, dice the onion and crush the garlic. Do not wash the chicken. Use a separate board and knife for it, and wash them and your hands afterwards.',
    'Fry {chicken-breast} in small cubes in {rapeseed-oil} in a wide lidded pan for 4 minutes, until browned.',
    'Add {onion}, {bell-pepper} and {garlic}, fry for 3 minutes, then stir in {sweet-paprika}.',
    'Add {parboiled-rice}, {chopped-tomatoes}, {salt}, {black-pepper} and water just to cover. Cover and simmer for about 18 minutes, until the rice is soft.',
    'Check that the chicken has had 70 °C in the centre for 2 minutes, with no pink and clear juices.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. The chicken goes into the box with the rice.',
  ],
  minutes: {
    active: 20,
    total: 30,
  },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
