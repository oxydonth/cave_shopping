import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'abgoosht',
  title: {
    en: 'Beef, chickpea and potato broth with bread',
    de: 'Rindfleisch-Kichererbsen-Topf mit Fladenbrot',
    faLatin: 'Abgoosht',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-floury',
      grams: 250,
    },
    {
      ingredientId: 'beef-stewing',
      grams: 240,
    },
    {
      ingredientId: 'chickpeas-can',
      grams: 150,
    },
    {
      ingredientId: 'tomato',
      grams: 150,
    },
    {
      ingredientId: 'onion',
      grams: 150,
    },
    {
      ingredientId: 'white-beans-can',
      grams: 120,
    },
    {
      ingredientId: 'flatbread',
      grams: 120,
      plate: true,
    },
    {
      ingredientId: 'radish',
      grams: 80,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 20,
    },
    {
      ingredientId: 'mint',
      grams: 10,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'dried-lime',
      grams: 8,
    },
    {
      ingredientId: 'garlic',
      grams: 8,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 5,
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
    'Put {beef-stewing} in cubes, {onion} in quarters, {turmeric}, {black-pepper} and {dried-lime}, pierced, into a large pot with plenty of water. Bring to the boil, skim, and simmer covered for 90 minutes. Lamb shank is the classic choice.',
    'Rinse {chickpeas-can} and {white-beans-can}. Add them with {potato-floury} in pieces, {tomato} in quarters, {tomato-paste}, {garlic}, {rapeseed-oil} and {salt}, and bring back to the boil.',
    'Simmer for 40 minutes more, until the meat falls apart and the potatoes are soft.',
    'Ladle the broth into bowls. Lift out the solids, remove the limes and mash everything else coarsely.',
    'Put {flatbread} on a plate at the table, to tear into the broth and to wrap the mash in.',
    'Put {radish} and {mint} in separate small bowls; everyone takes what they like.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the radish and mint apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: {
    active: 20,
    total: 160,
  },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
