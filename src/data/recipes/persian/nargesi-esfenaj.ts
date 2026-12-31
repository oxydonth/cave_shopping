import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'nargesi-esfenaj',
  title: {
    en: 'Spinach with fried onion, eggs and flatbread',
    de: 'Spinat mit Zwiebeln und Eiern',
    faLatin: 'Nargesi Esfenaj',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'spinach-frozen',
      grams: 450,
    },
    {
      ingredientId: 'egg',
      grams: 220,
    },
    {
      ingredientId: 'onion',
      grams: 200,
    },
    {
      ingredientId: 'yoghurt-3-5',
      grams: 150,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'flatbread',
      grams: 140,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 20,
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
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Fry {onion} in thin half rings in {rapeseed-oil} until golden brown. Add {garlic} and {turmeric}.',
    'Add {spinach-frozen} and cook, stirring, until thawed and the water has gone. Season with {salt} and {black-pepper}.',
    'Make hollows, break in {egg}, cover and cook on low heat for about 6 minutes, until whites and yolks are set all the way through.',
    'Put {yoghurt-3-5} in a small bowl and {flatbread} on a plate at the table; everyone takes what they like.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the yoghurt apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: {
    active: 15,
    total: 25,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
