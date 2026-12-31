import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'ofenfisch-kartoffelsalat',
  title: {
    en: 'Crumbed oven fish, potato-cucumber salad',
    de: 'Ofenfisch mit Kartoffel-Gurken-Salat',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 600,
    },
    {
      ingredientId: 'saithe-frozen',
      grams: 350,
    },
    {
      ingredientId: 'cucumber',
      grams: 250,
      raw: true,
    },
    {
      ingredientId: 'egg',
      grams: 55,
    },
    {
      ingredientId: 'breadcrumbs',
      grams: 50,
    },
    {
      ingredientId: 'onion',
      grams: 50,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 28,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 25,
    },
    {
      ingredientId: 'mustard',
      grams: 10,
    },
    {
      ingredientId: 'dill',
      grams: 10,
      raw: true,
      plate: true,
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
    'Boil {potato-waxy} in their skins with {salt:0.5} for about 20 minutes until just soft. Thaw {saithe-frozen} in cold water in a bag and pat dry.',
    'Heat the oven to 220 °C. Beat {egg} on a plate with {salt:0.25} and put {breadcrumbs} on another.',
    'Dip the fish in the egg, then the crumbs, lay it on a lined tray brushed with {rapeseed-oil:0.3} and drizzle with {rapeseed-oil:0.2}.',
    'Bake for about 20 minutes, turning once, until crisp and the fish flakes easily and the egg coating is set all the way through.',
    'Dice {onion} and pour a few spoonfuls of boiling water over it in a large bowl. Add {wine-vinegar}, {mustard}, {rapeseed-oil:0.5}, {black-pepper} and {salt:0.25}.',
    'Peel and slice the potatoes while warm, slice {cucumber} and mix both into the dressing.',
    'Put {dill} in a small bowl at the table; everyone takes what they like. Serve the fish with the salad.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 25,
    total: 45,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
