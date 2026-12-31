import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kabab-tabei',
  title: {
    en: 'Pan kebab with tomatoes, flatbread',
    de: 'Pfannenkebab mit Tomaten und Fladenbrot',
    faLatin: 'Kabab Tabei',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'tomato',
      grams: 350,
    },
    {
      ingredientId: 'beef-mince',
      grams: 280,
    },
    {
      ingredientId: 'flatbread',
      grams: 160,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 100,
    },
    {
      ingredientId: 'radish',
      grams: 80,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'parsley',
      grams: 15,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 10,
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
    'Grate {onion:0.5} and squeeze out its juice. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Knead {beef-mince} with the onion, {turmeric}, {black-pepper} and {salt:0.75} for a few minutes until it binds.',
    'Spread the meat thinly in a cold pan brushed with {rapeseed-oil}, score it into strips and cook covered on medium heat for 8 minutes. Turn the strips and cook until the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear.',
    'Halve {tomato}, add to the pan with {onion:0.5} in rings and {salt:0.25}, and cook covered for about 8 minutes until the tomatoes are soft.',
    'Put {radish} and {parsley} in separate small bowls; everyone takes what they like.',
    'Serve the kebab and tomatoes with {flatbread} on a plate at the table.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the radish and parsley apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: {
    active: 20,
    total: 25,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: true,
} satisfies Recipe;
