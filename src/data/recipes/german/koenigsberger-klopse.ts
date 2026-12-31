import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'koenigsberger-klopse',
  title: {
    en: 'Meatballs in caper sauce, potatoes',
    de: 'Königsberger Klopse',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 500,
    },
    {
      ingredientId: 'beef-mince',
      grams: 260,
    },
    {
      ingredientId: 'milk-1-5',
      grams: 200,
    },
    {
      ingredientId: 'carrot',
      grams: 200,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'egg',
      grams: 55,
    },
    {
      ingredientId: 'capers',
      grams: 30,
    },
    {
      ingredientId: 'breadcrumbs',
      grams: 25,
    },
    {
      ingredientId: 'butter',
      grams: 20,
    },
    {
      ingredientId: 'wheat-flour',
      grams: 20,
    },
    {
      ingredientId: 'lemon',
      grams: 15,
    },
    {
      ingredientId: 'salt',
      grams: 3,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
    {
      ingredientId: 'bay-leaf',
      grams: 0.5,
    },
  ],
  steps: [
    'Peel the potatoes and carrots and cut them into pieces. Chop the onion finely. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Knead {beef-mince}, the chopped onion, {egg}, {breadcrumbs}, {milk-1-5:0.25}, {black-pepper} and {salt:0.5} and roll 8 balls. Veal is the classic choice instead of beef.',
    'Simmer the balls, with {onion} in them, gently in salted water with {bay-leaf} for about 15 minutes, until the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear. Lift out and keep the water.',
    'Boil {potato-waxy} and {carrot} with {salt:0.25} for about 20 minutes until soft.',
    'Melt {butter}, stir in {wheat-flour} for 1 minute, whisk in {milk-1-5:0.75} and one cup of the cooking water and simmer for 5 minutes.',
    'Add {capers}, the juice of {lemon} and {salt:0.25} and simmer for 1 minute, then warm the balls in the sauce. Serve with the potatoes and carrots.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: { active: 35, total: 55 },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
