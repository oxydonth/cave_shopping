import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'yeralma-yumurta',
  title: {
    en: 'Boiled potatoes and eggs with dried mint',
    de: 'Gekochte Kartoffeln und Eier mit getrockneter Minze',
    faLatin: 'Yeralma Yumurta',
  },
  cuisine: 'persian',
  slots: ['breakfast'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 450,
    },
    {
      ingredientId: 'egg',
      grams: 220,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 14,
    },
    {
      ingredientId: 'salt',
      grams: 3,
    },
    {
      ingredientId: 'dried-mint',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.3,
    },
  ],
  steps: [
    'Peel {potato-waxy}, halve them and boil with {salt:0.5} for about 20 minutes until soft.',
    'Boil {egg} for 10 minutes, until set all the way through, then cool under cold water and peel.',
    'Mash potatoes and eggs coarsely on the plates with a fork.',
    'Drizzle with {rapeseed-oil} and season with {dried-mint}, {black-pepper} and {salt:0.5}. Butter is the classic choice instead of oil.',
    'Keep leftover potatoes and eggs in a closed box in the fridge, put in within 2 hours, at 7 °C or colder.',
  ],
  minutes: {
    active: 10,
    total: 25,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
