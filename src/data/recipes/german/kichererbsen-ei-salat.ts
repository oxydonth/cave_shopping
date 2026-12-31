import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kichererbsen-ei-salat',
  title: {
    en: 'Chickpea salad with egg and gherkins',
    de: 'Kichererbsensalat mit Ei und Gewürzgurken',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chickpeas-can',
      grams: 400,
    },
    {
      ingredientId: 'egg',
      grams: 220,
      plate: true,
    },
    {
      ingredientId: 'carrot',
      grams: 150,
      raw: true,
    },
    {
      ingredientId: 'gherkins',
      grams: 100,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 60,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 24,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 20,
    },
    {
      ingredientId: 'mustard',
      grams: 10,
    },
    {
      ingredientId: 'salt',
      grams: 3,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Boil {egg} for 10 minutes, until set all the way through, cool under cold water and peel. Put them, halved, on a plate at the table.',
    'Dice the onion and simmer {onion} for 2 minutes with {wine-vinegar} and a spoonful of water. Pour into a large bowl and stir in {mustard}, {rapeseed-oil}, {salt} (more to taste) and {black-pepper}.',
    'Rinse {chickpeas-can}, grate {carrot} and mix both into the dressing.',
    'Put {gherkins} in a small bowl; everyone takes what they like, eggs too.',
    'Keep the salad in a closed box and the eggs beside it in the fridge, at 7 °C or colder, put in within 2 hours.',
  ],
  minutes: {
    active: 15,
    total: 25,
  },
  leftovers: {
    days: 2,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
