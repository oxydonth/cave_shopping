import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'spinat-ei-kartoffeln',
  title: {
    en: 'Creamed spinach, eggs, potatoes',
    de: 'Rahmspinat mit Ei und Kartoffeln',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 580,
    },
    {
      ingredientId: 'spinach-frozen',
      grams: 400,
    },
    {
      ingredientId: 'egg',
      grams: 220,
    },
    {
      ingredientId: 'milk-1-5',
      grams: 100,
    },
    {
      ingredientId: 'onion',
      grams: 60,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 14,
    },
    {
      ingredientId: 'butter',
      grams: 12,
    },
    {
      ingredientId: 'cornstarch',
      grams: 8,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
    {
      ingredientId: 'nutmeg',
      grams: 0.3,
    },
  ],
  steps: [
    'Peel the potatoes, cut them into small cubes and boil {potato-waxy} with {salt:0.5} for about 15 minutes until soft.',
    'Fry {onion}, finely chopped, in {butter} until soft, add {spinach-frozen} and cook covered for about 10 minutes until thawed.',
    'Stir {cornstarch} into {milk-1-5}, add to the spinach and simmer for 2 minutes. Season with {nutmeg}, {black-pepper} and {salt:0.25}.',
    'Meanwhile fry {egg} in {rapeseed-oil} on medium heat, covered, until whites and yolks are set all the way through. Season with {salt:0.25}.',
    'Serve the eggs with the spinach and potatoes.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: { active: 25, total: 30 },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
