import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'overnight-oats-beeren',
  title: {
    en: 'Overnight oats with berries',
    de: 'Overnight Oats mit Beeren',
  },
  cuisine: 'other',
  slots: ['breakfast', 'snack'],
  items: [
    {
      ingredientId: 'yoghurt-3-5',
      grams: 250,
      raw: true,
    },
    {
      ingredientId: 'berries-frozen',
      grams: 200,
      plate: true,
    },
    {
      ingredientId: 'milk-1-5',
      grams: 150,
      raw: true,
    },
    {
      ingredientId: 'rolled-oats',
      grams: 110,
      raw: true,
    },
    {
      ingredientId: 'pumpkin-seeds',
      grams: 20,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'honey',
      grams: 15,
    },
  ],
  steps: [
    'Put {berries-frozen} in a small pan and boil, stirring, until the whole amount bubbles, then 3 minutes more, not in the microwave. Cool quickly in a shallow bowl set in cold water, cover and chill.',
    'Stir {rolled-oats}, {yoghurt-3-5}, {milk-1-5} and {honey} together in a box, close it and put it in the fridge overnight. No raw berries go in.',
    'In the morning fill two bowls with the oats and put the cooled berries in their own bowl; everyone takes what they like.',
    'Put {pumpkin-seeds} in a small bowl; everyone takes what they like.',
    'Keep the oats and berries covered and apart in the fridge, at 7 °C or colder, for no more than 2 days.',
  ],
  prepAhead: {
    hours: 8,
    text: 'The evening before: boil the berries, cool them quickly and stir the oats. Leave both covered in the fridge overnight.',
  },
  minutes: {
    active: 10,
    total: 10,
  },
  leftovers: {
    days: 2,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
