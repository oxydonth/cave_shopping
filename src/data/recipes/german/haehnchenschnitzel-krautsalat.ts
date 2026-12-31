import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'haehnchenschnitzel-krautsalat',
  title: {
    en: 'Oven chicken schnitzel, slaw, potatoes',
    de: 'Hähnchenschnitzel mit Krautsalat',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 400,
    },
    {
      ingredientId: 'white-cabbage',
      grams: 350,
      raw: true,
    },
    {
      ingredientId: 'chicken-breast',
      grams: 300,
    },
    {
      ingredientId: 'carrot',
      grams: 100,
      raw: true,
    },
    {
      ingredientId: 'egg',
      grams: 55,
    },
    {
      ingredientId: 'breadcrumbs',
      grams: 50,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 30,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 25,
    },
    {
      ingredientId: 'wheat-flour',
      grams: 20,
    },
    {
      ingredientId: 'sugar',
      grams: 6,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'caraway',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Cut {white-cabbage} very finely, grate {carrot} and knead them with {sugar}, {salt:0.5}, {wine-vinegar}, {caraway} and {rapeseed-oil:0.3}. Let the slaw stand.',
    'Heat the oven to 220 °C. Peel the potatoes, cut them into wedges, toss with {rapeseed-oil:0.3} on a tray and roast for 15 minutes.',
    'Do not wash the chicken. Use a separate board and knife for it, and wash them and your hands afterwards.',
    'Halve {chicken-breast} flat, season with {salt:0.25} and {black-pepper}, and dip in {wheat-flour}, then beaten {egg}, then {breadcrumbs}. Throw away leftover egg, flour and crumbs; wash plates, board and hands.',
    'Lay them on a lined tray, brush with {rapeseed-oil:0.4} and bake with {potato-waxy} and {salt:0.25} for about 20 minutes, turning once.',
    'It is done when the centre has had 70 °C for 2 minutes, with no pink and clear juices. Serve with the potatoes and slaw.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the slaw apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: {
    active: 30,
    total: 45,
  },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
