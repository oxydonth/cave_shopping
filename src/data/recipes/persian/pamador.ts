import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'pamador',
  title: {
    en: 'Tomato and garlic stew with eggs, rice',
    de: 'Tomaten-Knoblauch-Topf mit Eiern und Reis',
    faLatin: 'Pamador',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chopped-tomatoes',
      grams: 500,
      group: 'main',
    },
    {
      ingredientId: 'egg',
      grams: 220,
      group: 'main',
    },
    {
      ingredientId: 'basmati-rice',
      grams: 140,
      group: 'rice',
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 22,
      group: 'main',
    },
    {
      ingredientId: 'garlic',
      grams: 20,
      group: 'main',
    },
    {
      ingredientId: 'tomato-paste',
      grams: 20,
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
    'Rinse {basmati-rice}, put it in a pot with {salt:0.25} (more to taste) and water one finger width above it, boil until the water has sunk in, then cover tightly and cook on the lowest heat for 20 to 25 minutes.',
    'Slice {garlic} and fry it gently in {rapeseed-oil} until pale golden. Add {turmeric} and {tomato-paste} and fry for 1 minute.',
    'Add {chopped-tomatoes}, {salt:0.75} and {black-pepper} and simmer for about 12 minutes until thick.',
    'Make hollows, break in {egg}, cover and cook on low heat until the eggs are set all the way through.',
    'Serve the eggs and tomatoes with the rice.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. Chill the tomato and eggs within 2 hours; reheat until steaming.',
  ],
  minutes: { active: 15, total: 30 },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
