import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'strammer-max',
  title: {
    en: 'Rye bread with ham and fried egg',
    de: 'Strammer Max',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'mixed-rye-bread',
      grams: 240,
    },
    {
      ingredientId: 'egg',
      grams: 220,
    },
    {
      ingredientId: 'tomato',
      grams: 200,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'ham-cooked',
      grams: 120,
    },
    {
      ingredientId: 'gherkins',
      grams: 120,
      plate: true,
    },
    {
      ingredientId: 'butter',
      grams: 15,
      raw: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 8,
    },
    {
      ingredientId: 'chives',
      grams: 5,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'salt',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Spread {butter} on {mixed-rye-bread} and lay {ham-cooked} on top.',
    'Fry {egg} in {rapeseed-oil}, covered, over medium heat until whites and yolks are set all the way through. Season with {salt} and {black-pepper}.',
    'Lay the eggs on the bread.',
    'Put {tomato}, {gherkins} and {chives} in separate small bowls; everyone takes what they like at the table. Serve at once.',
  ],
  minutes: {
    active: 10,
    total: 10,
  },
  leftovers: {
    days: 0,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
