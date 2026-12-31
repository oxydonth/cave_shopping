import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'nudeln-haehnchen-paprika-rahm',
  title: {
    en: 'Pasta with chicken and peppers in cream sauce',
    de: 'Nudeln mit Hähnchen und Paprika in Rahmsoße',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chicken-breast',
      grams: 250,
    },
    {
      ingredientId: 'bell-pepper',
      grams: 250,
    },
    {
      ingredientId: 'short-pasta',
      grams: 160,
    },
    {
      ingredientId: 'sour-cream',
      grams: 100,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 15,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 14,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'sweet-paprika',
      grams: 4,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Cut the peppers and onion into strips. Do not wash the chicken. Use a separate board and knife for it, and wash them and your hands afterwards.',
    'Boil {short-pasta} in water with {salt:0.5} (more to taste) as long as the pack says, then drain. Start the pan while the water heats.',
    'Fry {chicken-breast} in thin strips in {rapeseed-oil} for 4 minutes, until browned. Add {onion} and {bell-pepper} and fry for 5 minutes.',
    'Stir in {tomato-paste}, {sweet-paprika}, {salt:0.5}, {black-pepper} and half a cup of water, cover and simmer for 5 minutes, until the centre of the chicken has had 70 °C for 2 minutes, with no pink and clear juices.',
    'Stir in {sour-cream} and heat through for 1 minute. Serve with the pasta.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 20,
    total: 25,
  },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
