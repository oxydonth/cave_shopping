import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kaesespaetzle',
  title: {
    en: 'Cheese spaetzle with onions and salad',
    de: 'Käsespätzle mit Salat',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'spaetzle-fresh',
      grams: 350,
    },
    {
      ingredientId: 'onion',
      grams: 250,
      plate: true,
    },
    {
      ingredientId: 'lettuce',
      grams: 150,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'cucumber',
      grams: 150,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'emmental',
      grams: 100,
    },
    {
      ingredientId: 'butter',
      grams: 15,
    },
    {
      ingredientId: 'wine-vinegar',
      grams: 15,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 10,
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
    'Cut {onion} into thin rings and fry them in {butter:0.5} and {rapeseed-oil:0.3} over medium heat for about 12 minutes until brown. Put them in a small bowl at the table.',
    'Meanwhile grate the cheese. Fry {spaetzle-fresh} in {butter:0.5} in a wide non-stick pan for about 5 minutes until hot.',
    'Season with {salt} and {black-pepper}, scatter {emmental} over them, cover and leave on low heat for about 3 minutes, until the cheese has melted.',
    'Put {lettuce}, {cucumber} and {chives} in separate bowls. Shake {wine-vinegar} and {rapeseed-oil:0.7} with a spoonful of water in a jar and put it beside them; everyone dresses their own at the table.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the salad and dressing apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: { active: 25, total: 25 },
  leftovers: {
    days: 2,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
