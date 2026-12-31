import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'bohneneintopf-weisse-bohnen',
  title: {
    en: 'White bean and potato stew',
    de: 'Weiße-Bohnen-Eintopf mit Kartoffeln',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 400,
    },
    {
      ingredientId: 'white-beans-can',
      grams: 480,
    },
    {
      ingredientId: 'carrot',
      grams: 200,
    },
    {
      ingredientId: 'onion',
      grams: 120,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 16,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 20,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 15,
    },
    {
      ingredientId: 'garlic',
      grams: 5,
    },
    {
      ingredientId: 'salt',
      grams: 5,
    },
    {
      ingredientId: 'marjoram',
      grams: 1,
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
    'Put a kettle of water on. Dice the onion and crush the garlic; peel the potatoes and carrots and cut them into cubes of 1 cm, so that they cook fast.',
    'Fry {onion} and {carrot} in {rapeseed-oil} for 3 minutes, add {garlic} and {tomato-paste} and fry for 1 minute.',
    'Add {potato-waxy}, {bay-leaf}, {marjoram}, {salt} and boiling water to just cover. Simmer covered for about 12 minutes until soft.',
    'Add {white-beans-can}, rinsed, for the last 5 minutes. Crush a few potatoes to thicken.',
    'Season with {wine-vinegar} and {black-pepper} and take out the bay leaf.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: { active: 15, total: 30 },
  leftovers: {
    days: 3,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
