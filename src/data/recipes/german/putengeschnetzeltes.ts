import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'putengeschnetzeltes',
  title: {
    en: 'Turkey strips in mushroom sauce, noodles',
    de: 'Putengeschnetzeltes mit Nudeln',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'turkey-breast',
      grams: 300,
    },
    {
      ingredientId: 'mushrooms',
      grams: 300,
    },
    {
      ingredientId: 'short-pasta',
      grams: 160,
    },
    {
      ingredientId: 'onion',
      grams: 100,
    },
    {
      ingredientId: 'sour-cream',
      grams: 100,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 15,
    },
    {
      ingredientId: 'mustard',
      grams: 10,
    },
    {
      ingredientId: 'parsley',
      grams: 10,
      raw: true,
      plate: true,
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
  ],
  steps: [
    'Slice the mushrooms and dice the onion. Cut the turkey into thin strips, with its own board and knife, and wash them and your hands. Do not wash the meat.',
    'Put water on for the pasta with {salt:0.25} (more to taste), add {short-pasta} when it boils, cook as long as the pack says and drain.',
    'Fry {turkey-breast} in {rapeseed-oil:0.5} on high heat until browned, about 4 minutes, then take it out.',
    'Fry {onion} and {mushrooms} in {rapeseed-oil:0.5} for 6 minutes.',
    'Stir {cornstarch} into a cup of cold water, add with {mustard} and {sour-cream} and simmer for 2 minutes.',
    'Return the turkey, season with {salt:0.75} and {black-pepper} and simmer for 5 minutes, until the centre has had 70 °C for 2 minutes, with no pink and clear juices.',
    'Put {parsley}, chopped, in a small bowl at the table; everyone takes what they like.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: { active: 25, total: 25 },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
