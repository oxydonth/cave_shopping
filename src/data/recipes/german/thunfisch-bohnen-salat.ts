import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'thunfisch-bohnen-salat',
  title: {
    en: 'Tuna and white bean salad with bread',
    de: 'Thunfisch-Bohnen-Salat mit Brot',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'white-beans-can',
      grams: 240,
    },
    {
      ingredientId: 'tuna-can',
      grams: 220,
    },
    {
      ingredientId: 'bell-pepper',
      grams: 200,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'mixed-rye-bread',
      grams: 160,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 60,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'gherkins',
      grams: 60,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 25,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 20,
    },
    {
      ingredientId: 'parsley',
      grams: 15,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'mustard',
      grams: 8,
    },
    {
      ingredientId: 'salt',
      grams: 2,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Drain {tuna-can} and rinse {white-beans-can}.',
    'Stir {rapeseed-oil}, {wine-vinegar}, {mustard}, {salt} and {black-pepper} into a dressing and mix it with the beans and tuna in a bowl.',
    'Cut {bell-pepper} and {onion} into separate small bowls and put {gherkins} and {parsley} in two more; everyone takes what they like at the table.',
    'Serve the salad with {mixed-rye-bread} on a plate beside it.',
    'Keep leftovers, packed apart from the fresh toppings, in closed boxes in the fridge at 7 °C or colder, and put them in within 2 hours.',
  ],
  minutes: {
    active: 15,
    total: 15,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
