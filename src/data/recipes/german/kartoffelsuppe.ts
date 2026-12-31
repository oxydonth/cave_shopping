import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kartoffelsuppe',
  title: {
    en: 'Potato soup with egg',
    de: 'Kartoffelsuppe mit Ei',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-floury',
      grams: 500,
    },
    {
      ingredientId: 'carrot',
      grams: 150,
    },
    {
      ingredientId: 'celeriac',
      grams: 120,
    },
    {
      ingredientId: 'leek',
      grams: 120,
    },
    {
      ingredientId: 'mixed-rye-bread',
      grams: 120,
      plate: true,
    },
    {
      ingredientId: 'egg',
      grams: 110,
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
      ingredientId: 'butter',
      grams: 18,
    },
    {
      ingredientId: 'chives',
      grams: 10,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'salt',
      grams: 6,
    },
    {
      ingredientId: 'marjoram',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
    {
      ingredientId: 'nutmeg',
      grams: 0.3,
    },
  ],
  steps: [
    'Peel the potatoes, carrots and celeriac and cut them into cubes. Slice the leek and dice the onion.',
    'Fry {onion} and {leek} in {butter} until soft, then add {potato-floury}, {carrot}, {celeriac}, {marjoram}, {salt} and hot water to cover.',
    'Simmer covered for about 20 minutes until soft. Mash about half in the pot and season with {black-pepper} and {nutmeg}.',
    'Meanwhile boil {egg} for 10 minutes, until set all the way through. Cool, peel, chop and put it in its own small bowl.',
    'Put {sour-cream} and {chives} in separate small bowls and {mixed-rye-bread} on a plate; everyone takes what they like at the table.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the sour cream, chives and chopped egg apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: {
    active: 20,
    total: 45,
  },
  leftovers: {
    days: 3,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
