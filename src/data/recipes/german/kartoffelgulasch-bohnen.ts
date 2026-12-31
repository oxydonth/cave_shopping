import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kartoffelgulasch-bohnen',
  title: {
    en: 'Potato goulash with kidney beans',
    de: 'Kartoffelgulasch mit Kidneybohnen',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 600,
    },
    {
      ingredientId: 'kidney-beans-can',
      grams: 510,
    },
    {
      ingredientId: 'onion',
      grams: 250,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 40,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 20,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 10,
    },
    {
      ingredientId: 'garlic',
      grams: 8,
    },
    {
      ingredientId: 'sweet-paprika',
      grams: 8,
    },
    {
      ingredientId: 'salt',
      grams: 5,
    },
    {
      ingredientId: 'caraway',
      grams: 1,
    },
    {
      ingredientId: 'marjoram',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Put a kettle of water on. Slice the onion, crush the garlic, peel the potatoes and cut them into cubes of 1 cm, so that they cook fast.',
    'Fry {onion} in {rapeseed-oil} until golden, add {garlic}, {tomato-paste}, {sweet-paprika} and {caraway} and fry briefly on low heat so the paprika does not burn.',
    'Add {potato-waxy}, {marjoram}, {salt} and boiling water to just cover. Simmer covered for about 12 minutes until soft.',
    'Add {kidney-beans-can}, rinsed, for the last 4 minutes, until the sauce is thick.',
    'Season with {wine-vinegar} and {black-pepper}.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: { active: 15, total: 30 },
  leftovers: {
    days: 3,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
