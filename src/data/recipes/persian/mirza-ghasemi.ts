import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'mirza-ghasemi',
  title: {
    en: 'Smoky aubergine with garlic, egg and flatbread',
    de: 'Auberginen mit Knoblauch und Ei',
    faLatin: 'Mirza Ghasemi',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'aubergine',
      grams: 600,
    },
    {
      ingredientId: 'tomato',
      grams: 250,
    },
    {
      ingredientId: 'egg',
      grams: 165,
    },
    {
      ingredientId: 'flatbread',
      grams: 140,
      plate: true,
    },
    {
      ingredientId: 'yoghurt-3-5',
      grams: 100,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 26,
    },
    {
      ingredientId: 'garlic',
      grams: 25,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 15,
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
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Put {aubergine}, pricked, on a tray close under the oven grill and grill for 25 to 30 minutes, turning, until the skin is black and the flesh soft.',
    'Let them cool a little, peel off the skin and chop the flesh finely.',
    'Fry {garlic}, chopped, in {rapeseed-oil} until pale golden, add {turmeric} and the aubergine and fry for 5 minutes.',
    'Add {tomato}, chopped, and {tomato-paste}, {salt} and {black-pepper}. Simmer for about 10 minutes until most liquid has gone.',
    'Make hollows, break in {egg}, cover and cook on low heat until the eggs are set all the way through.',
    'Put {yoghurt-3-5} in a small bowl and {flatbread} on a plate at the table; everyone takes what they like.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the yoghurt apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: {
    active: 20,
    total: 60,
  },
  leftovers: {
    days: 2,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
