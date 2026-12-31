import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'gruenkohl-kassler',
  title: {
    en: 'Kale with smoked pork',
    de: 'Grünkohl mit Kassler',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 450,
    },
    {
      ingredientId: 'kale-frozen',
      grams: 450,
    },
    {
      ingredientId: 'kassler',
      grams: 280,
    },
    {
      ingredientId: 'onion',
      grams: 120,
    },
    {
      ingredientId: 'mustard',
      grams: 20,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 18,
    },
    {
      ingredientId: 'rolled-oats',
      grams: 15,
    },
    {
      ingredientId: 'salt',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Peel the potatoes, cut them into pieces and dice the onion. The smoked pork is raw: wash hands and whatever it touches.',
    'Fry {onion} in {rapeseed-oil} until soft, add {kale-frozen} and a cup of water and simmer covered for 25 minutes.',
    'Lay {kassler} on the kale, sprinkle {rolled-oats} around it, cover and simmer for 20 minutes more, until its middle has had 70 °C for 2 minutes. No thermometer: cut the thickest piece; it must steam and be as hot inside as outside. It stays pink, being cured.',
    'Meanwhile boil {potato-waxy} with {salt:0.5} for about 20 minutes until soft.',
    'Season the kale with {black-pepper} and {salt:0.5}. Put {mustard} in a small bowl at the table and serve the meat, sliced, with kale and potatoes.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: { active: 15, total: 60 },
  leftovers: {
    days: 3,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
