import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'bauernfruehstueck',
  title: {
    en: 'Farmhouse potato omelette with ham',
    de: 'Bauernfrühstück',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 600,
    },
    {
      ingredientId: 'egg',
      grams: 220,
    },
    {
      ingredientId: 'tomato',
      grams: 200,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'gherkins',
      grams: 120,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 100,
    },
    {
      ingredientId: 'ham-cooked',
      grams: 80,
    },
    {
      ingredientId: 'milk-1-5',
      grams: 40,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 24,
    },
    {
      ingredientId: 'chives',
      grams: 10,
      raw: true,
      plate: true,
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
    'Peel the potatoes and cut them into thin slices. Dice the onion and ham.',
    'Fry {potato-waxy} in {rapeseed-oil} in a wide pan, covered, for 10 minutes, turning now and then.',
    'Add {onion} and {ham-cooked} and fry uncovered for 5 minutes until golden.',
    'Whisk {egg} with {milk-1-5}, {salt} and {black-pepper}, pour over, cover and cook on low heat until set all the way through.',
    'Put {tomato} and {chives} in separate small bowls and {gherkins} in another; everyone takes what they like at the table.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the tomato, chives and gherkins apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: {
    active: 20,
    total: 25,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
