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
    'Put a kettle of water on. Boil {parboiled-rice} with {salt:0.25} (more to taste) as long as the pack says, about 18 minutes, then drain.',
    'Meanwhile dice the onion, cut the cabbage into fine strips and grate the carrots.',
    'Fry {onion}, {white-cabbage} and {carrot} in {rapeseed-oil:0.75} in a wide pan for about 10 minutes, until soft and lightly browned.',
    'Stir in the rice with {sweet-paprika}, {caraway}, {salt:0.75} and {black-pepper}.',
    'In a second pan fry {egg} in {rapeseed-oil:0.25}, covered, until set all the way through, and put them on a plate at the table.',
    'Serve the rice; everyone takes an egg if they like.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. Chill the eggs too and eat them the next day.',
  ],
  minutes: { active: 20, total: 30 },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
