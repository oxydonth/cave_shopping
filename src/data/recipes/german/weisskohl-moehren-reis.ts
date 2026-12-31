import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'weisskohl-moehren-reis',
  title: {
    en: 'Cabbage and carrot rice with fried egg',
    de: 'Weißkohl-Möhren-Reis mit Spiegelei',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'white-cabbage',
      grams: 350,
    },
    {
      ingredientId: 'egg',
      grams: 220,
      plate: true,
    },
    {
      ingredientId: 'carrot',
      grams: 150,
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
      grams: 24,
    },
    {
      ingredientId: 'salt',
      grams: 5,
    },
    {
      ingredientId: 'sweet-paprika',
      grams: 2,
    },
    {
      ingredientId: 'caraway',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Cut the cabbage into fine strips, grate the carrots and dice the onion.',
    'Fry {onion}, {white-cabbage} and {carrot} in {rapeseed-oil:0.75} in a wide lidded pan for 7 minutes, until lightly browned.',
    'Add {parboiled-rice}, {sweet-paprika}, {caraway}, {salt}, {black-pepper} and water one finger width above. Cover and cook on low heat for about 20 minutes until the rice is soft.',
    'In a second pan fry {egg} in {rapeseed-oil:0.25}, covered, until set all the way through, and put them on a plate at the table.',
    'Serve the rice; everyone takes an egg if they like.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. Chill the eggs too and eat them the next day.',
  ],
  minutes: {
    active: 20,
    total: 30,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
