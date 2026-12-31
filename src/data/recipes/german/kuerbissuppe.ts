import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kuerbissuppe',
  title: {
    en: 'Pumpkin soup with seeds',
    de: 'Kürbissuppe',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'hokkaido-squash',
      grams: 600,
    },
    {
      ingredientId: 'potato-floury',
      grams: 200,
    },
    {
      ingredientId: 'white-beans-can',
      grams: 150,
    },
    {
      ingredientId: 'mixed-rye-bread',
      grams: 120,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'sour-cream',
      grams: 60,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'pumpkin-seeds',
      grams: 30,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 15,
    },
    {
      ingredientId: 'salt',
      grams: 3,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Seed the squash (the skin can stay on) and cut it and the potatoes into cubes. Dice the onion.',
    'Fry {onion} in {rapeseed-oil} until soft, add {hokkaido-squash} and {potato-floury} and fry for 3 minutes.',
    'Add {salt} and hot water to just cover and simmer for about 20 minutes until soft.',
    'Add {white-beans-can}, rinsed, and {black-pepper}, simmer for 3 minutes and blend until smooth; thin with water if needed.',
    'Toast {pumpkin-seeds} in a dry pan for 2 minutes and put them in a small bowl at the table.',
    'Put {sour-cream} in a small bowl and {mixed-rye-bread} on a plate; everyone takes what they like at the table.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the sour cream apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: {
    active: 15,
    total: 40,
  },
  leftovers: {
    days: 3,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
