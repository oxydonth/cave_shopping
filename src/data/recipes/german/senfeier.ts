import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'senfeier',
  title: {
    en: 'Eggs in mustard sauce, potatoes',
    de: 'Senfeier',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 550,
    },
    {
      ingredientId: 'milk-1-5',
      grams: 300,
    },
    {
      ingredientId: 'egg',
      grams: 220,
    },
    {
      ingredientId: 'lettuce',
      grams: 120,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'mustard',
      grams: 35,
    },
    {
      ingredientId: 'butter',
      grams: 20,
    },
    {
      ingredientId: 'cornstarch',
      grams: 15,
    },
    {
      ingredientId: 'lemon',
      grams: 10,
      raw: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 8,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 10,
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
    'Peel the potatoes and cut them into small cubes. Boil {potato-waxy} with {salt:0.25} for about 15 minutes until soft.',
    'Boil {egg} for 10 minutes, until set all the way through. Cool under cold water and peel.',
    'Melt {butter} in a pan. Stir {cornstarch} into a little of the cold milk, then pour it with the rest of the {milk-1-5} onto the butter and simmer for 2 minutes, stirring.',
    'Take the sauce off the stove, whisk in {mustard}, {salt:0.75}, {black-pepper} and the juice of {lemon}, and lay in the halved eggs.',
    'Put {lettuce} in a bowl at the table, with {rapeseed-oil} and {wine-vinegar} beside it in small jugs. Serve the eggs and sauce over the potatoes.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the lettuce apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: { active: 25, total: 30 },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
