import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'khorak-e-loobia',
  title: {
    en: 'Bean stew with mushrooms, flatbread',
    de: 'Bohnentopf mit Champignons und Fladenbrot',
    faLatin: 'Khorak-e Loobia',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'kidney-beans-can',
      grams: 500,
    },
    {
      ingredientId: 'mushrooms',
      grams: 200,
    },
    {
      ingredientId: 'flatbread',
      grams: 150,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 150,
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
      ingredientId: 'lemon',
      grams: 20,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'garlic',
      grams: 8,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'turmeric',
      grams: 1.5,
    },
    {
      ingredientId: 'cinnamon',
      grams: 0.5,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Fry {onion}, chopped, in {rapeseed-oil} until golden, add {mushrooms} in quarters and fry for 5 minutes.',
    'Stir in {garlic}, {turmeric}, {cinnamon} and {tomato-paste} and fry for 1 minute.',
    'Add {kidney-beans-can}, rinsed, {salt}, {black-pepper} and a cup of hot water. Simmer for 10 minutes until the sauce is thick. Pinto beans are the classic choice.',
    'Put {lemon} wedges in a small bowl and {flatbread} on a plate at the table; everyone takes what they like.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: { active: 20, total: 30 },
  leftovers: {
    days: 3,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
