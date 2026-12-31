import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'haferbrei-apfel-walnuss',
  title: {
    en: 'Porridge with apple and walnuts',
    de: 'Haferbrei mit Apfel und Walnüssen',
  },
  cuisine: 'other',
  slots: ['breakfast'],
  items: [
    {
      ingredientId: 'oat-drink',
      grams: 400,
    },
    {
      ingredientId: 'apple',
      grams: 250,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'rolled-oats',
      grams: 110,
    },
    {
      ingredientId: 'walnuts',
      grams: 25,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'honey',
      grams: 10,
    },
    {
      ingredientId: 'cinnamon',
      grams: 1,
    },
  ],
  steps: [
    'Put {rolled-oats}, {oat-drink} and {cinnamon} in a pan, bring to the boil and simmer gently for about 4 minutes, stirring, until thick.',
    'Grate or slice {apple} into its own bowl and put {walnuts} in another; everyone takes what they like.',
    'Pour the porridge into two bowls and drizzle with {honey}.',
  ],
  minutes: {
    active: 10,
    total: 10,
  },
  leftovers: {
    days: 0,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
