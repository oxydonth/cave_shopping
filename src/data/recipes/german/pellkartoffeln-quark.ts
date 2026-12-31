import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'pellkartoffeln-quark',
  title: {
    en: 'Potatoes with herb quark',
    de: 'Pellkartoffeln mit Kräuterquark',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 720,
    },
    {
      ingredientId: 'quark-low-fat',
      grams: 500,
      raw: true,
    },
    {
      ingredientId: 'cucumber',
      grams: 100,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'yoghurt-3-5',
      grams: 50,
      raw: true,
    },
    {
      ingredientId: 'radish',
      grams: 50,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 40,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 24,
    },
    {
      ingredientId: 'chives',
      grams: 20,
      raw: true,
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
    'Wash {potato-waxy} and boil them in their skins with {salt:0.5} for 20 to 30 minutes, until a knife slides in.',
    'Chop the chives finely. Stir {quark-low-fat}, {yoghurt-3-5}, {chives}, {rapeseed-oil}, {black-pepper} and {salt:0.5} until smooth.',
    'Cut {cucumber}, {radish} and {onion} into separate small bowls; everyone takes what they like at the table.',
    'Drain the potatoes and serve them with the herb quark. Peel them at the table.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the quark and vegetables apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: {
    active: 15,
    total: 35,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
