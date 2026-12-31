import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'ofenhaehnchen-wurzelgemuese',
  title: {
    en: 'Tray chicken with root vegetables',
    de: 'Hähnchen vom Blech mit Wurzelgemüse',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 520,
    },
    {
      ingredientId: 'chicken-thigh',
      grams: 350,
    },
    {
      ingredientId: 'carrot',
      grams: 200,
    },
    {
      ingredientId: 'celeriac',
      grams: 150,
    },
    {
      ingredientId: 'onion',
      grams: 150,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 22,
    },
    {
      ingredientId: 'sweet-paprika',
      grams: 4,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'marjoram',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Heat the oven to 200 °C. Cut the potatoes, carrots, celeriac and onion into chunks.',
    'Toss {potato-waxy}, {carrot}, {celeriac} and {onion} with {rapeseed-oil:0.75}, {marjoram} and {salt:0.5} on a large tray and roast for 25 minutes.',
    'Do not wash the chicken. Use a separate board and knife for it, and wash them and your hands afterwards.',
    'Rub {chicken-thigh} with {rapeseed-oil:0.25}, {sweet-paprika}, {black-pepper} and {salt:0.5}, lay it among the vegetables and roast for about 30 minutes more.',
    'It is done when the centre of the thickest piece has had 70 °C for 2 minutes, with no pink and clear juices.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 15,
    total: 60,
  },
  leftovers: {
    days: 2,
    freezable: false,
  },
  cookEarly: true,
} satisfies Recipe;
