import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'quark-obst-kerne',
  title: {
    en: 'Quark with fruit and seeds',
    de: 'Quark mit Obst und Kernen',
  },
  cuisine: 'other',
  slots: ['breakfast', 'snack'],
  items: [
    {
      ingredientId: 'quark-low-fat',
      grams: 400,
      raw: true,
    },
    {
      ingredientId: 'berries-frozen',
      grams: 200,
      plate: true,
    },
    {
      ingredientId: 'banana',
      grams: 160,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'milk-1-5',
      grams: 60,
      raw: true,
    },
    {
      ingredientId: 'pumpkin-seeds',
      grams: 40,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'honey',
      grams: 10,
    },
  ],
  steps: [
    'Put {berries-frozen} in a small pan and boil, stirring, until the whole amount bubbles, then 3 minutes more. Do not use the microwave. Cool quickly in a shallow bowl set in cold water; never serve them raw.',
    'Stir {quark-low-fat}, {milk-1-5} and {honey} until smooth and fill two bowls.',
    'Slice {banana} into a small bowl and put {pumpkin-seeds} in another; everyone takes what they like.',
    'Serve the cooled berries in their own bowl beside the quark; everyone takes what they like. Eat soon; if it is for tomorrow, keep quark and berries covered in the fridge.',
  ],
  minutes: {
    active: 10,
    total: 10,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
