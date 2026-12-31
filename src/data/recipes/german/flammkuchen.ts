import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'flammkuchen',
  title: {
    en: 'Tarte flambée with bacon and salad',
    de: 'Flammkuchen mit Salat',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'wheat-flour',
      grams: 200,
    },
    {
      ingredientId: 'onion',
      grams: 150,
    },
    {
      ingredientId: 'lettuce',
      grams: 150,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'sour-cream',
      grams: 120,
    },
    {
      ingredientId: 'quark-low-fat',
      grams: 100,
    },
    {
      ingredientId: 'bacon',
      grams: 60,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 24,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 15,
    },
    {
      ingredientId: 'chives',
      grams: 10,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Knead {wheat-flour}, {rapeseed-oil:0.6}, {salt:0.5} and about half a cup of water into a smooth dough and let it rest for 10 minutes.',
    'Heat the oven to 240 °C with a tray in it. Cut the onion into very thin rings.',
    'Roll the dough out as thin as you can on baking paper. Spread {sour-cream} and {quark-low-fat}, stirred with {salt:0.25} and {black-pepper}, over it.',
    'Scatter {onion} and {bacon} on top and bake on the hot tray for 10 to 12 minutes, until the edges are brown and crisp.',
    'Put {lettuce} and {chives} in separate bowls. Shake {wine-vinegar}, {rapeseed-oil:0.4} and {salt:0.25} in a jar; everyone dresses their own at the table.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the salad and dressing apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: {
    active: 25,
    total: 40,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
