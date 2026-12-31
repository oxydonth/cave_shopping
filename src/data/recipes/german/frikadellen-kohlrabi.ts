import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'frikadellen-kohlrabi',
  title: {
    en: 'Meat patties, creamed kohlrabi, potatoes',
    de: 'Frikadellen mit Rahmkohlrabi',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 420,
      group: 'side',
    },
    {
      ingredientId: 'kohlrabi',
      grams: 350,
      group: 'main',
    },
    {
      ingredientId: 'beef-mince',
      grams: 260,
      group: 'main',
    },
    {
      ingredientId: 'milk-1-5',
      grams: 120,
      group: 'main',
    },
    {
      ingredientId: 'onion',
      grams: 70,
      group: 'main',
    },
    {
      ingredientId: 'egg',
      grams: 55,
      group: 'main',
    },
    {
      ingredientId: 'breadcrumbs',
      grams: 25,
      group: 'main',
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 15,
      group: 'main',
    },
    {
      ingredientId: 'mustard',
      grams: 10,
      group: 'main',
    },
    {
      ingredientId: 'wheat-flour',
      grams: 10,
      group: 'main',
    },
    {
      ingredientId: 'butter',
      grams: 10,
      group: 'main',
    },
    {
      ingredientId: 'parsley',
      grams: 10,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'salt',
      grams: 4,
      group: 'main',
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
      group: 'main',
    },
    {
      ingredientId: 'nutmeg',
      grams: 0.3,
      group: 'main',
    },
  ],
  steps: [
    'Peel the potatoes and kohlrabi; halve the potatoes and cut the kohlrabi into sticks. Chop the onion finely.',
    'In a bowl, soak {breadcrumbs} in {milk-1-5:0.25}, then knead with {beef-mince}, {egg}, the onion, {mustard}, {black-pepper} and {salt:0.5} into 4 flat patties. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Boil {potato-waxy} in water with {salt:0.25} (more to taste) for about 20 minutes, until a knife slides in easily.',
    'Simmer {kohlrabi} in a little water with {salt:0.25} (more to taste) for about 10 minutes until tender. Drain and keep half a cup of the water.',
    'Fry the patties, with {onion} inside them, in {rapeseed-oil} over medium heat for about 6 minutes a side, then cover until the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear.',
    'Melt {butter}, stir {wheat-flour} into it for 1 minute, whisk in {milk-1-5:0.75} and the half cup of kohlrabi water, and simmer for 3 minutes. Season with {nutmeg} and warm the kohlrabi in the sauce.',
    'Chop {parsley} and put it in a small bowl at the table; everyone takes what they like. Serve the patties with the creamed kohlrabi and potatoes.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: { active: 35, total: 50 },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
