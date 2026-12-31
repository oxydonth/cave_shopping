import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'nudelauflauf-gemuese',
  title: {
    en: 'Vegetable pasta bake',
    de: 'Nudelauflauf mit Gemüse',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chopped-tomatoes',
      grams: 300,
    },
    {
      ingredientId: 'courgette',
      grams: 250,
    },
    {
      ingredientId: 'bell-pepper',
      grams: 200,
    },
    {
      ingredientId: 'short-pasta',
      grams: 160,
    },
    {
      ingredientId: 'milk-1-5',
      grams: 100,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'emmental',
      grams: 70,
    },
    {
      ingredientId: 'egg',
      grams: 55,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 10,
    },
    {
      ingredientId: 'garlic',
      grams: 5,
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
    'Heat the oven to 200 °C. Cut the courgette and pepper into small cubes, dice the onion and crush the garlic.',
    'Boil {short-pasta} in salted water with {salt:0.25} (more to taste) for 2 minutes less than the pack says, then drain.',
    'Fry {onion}, {courgette} and {bell-pepper} in {rapeseed-oil} for 5 minutes, add {garlic}, {chopped-tomatoes}, {salt:0.75} and {black-pepper} and simmer for 5 minutes.',
    'Mix the pasta with the sauce and put it in an oven dish.',
    'Whisk {egg} with {milk-1-5}, pour over, top with {emmental}, grated, and bake for about 30 minutes, until the top is golden and the egg is set all the way through.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: { active: 20, total: 55 },
  leftovers: {
    days: 3,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
