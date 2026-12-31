import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kuku-sibzamini',
  title: {
    en: 'Potato and egg cakes with salad',
    de: 'Kartoffel-Ei-Küchlein mit Salat',
    faLatin: 'Kuku Sibzamini',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-floury',
      grams: 450,
    },
    {
      ingredientId: 'tomato',
      grams: 200,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'egg',
      grams: 165,
    },
    {
      ingredientId: 'cucumber',
      grams: 150,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'yoghurt-3-5',
      grams: 150,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'flatbread',
      grams: 100,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 26,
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
      ingredientId: 'saffron',
      grams: 0.1,
    },
  ],
  steps: [
    'Boil {potato-floury} whole in salted water with {salt:0.25} (more to taste) for about 25 minutes, until soft. Peel and mash them.',
    'Grate the onion. Crush {saffron} and soak it in a spoonful of hot water.',
    'Knead the potatoes with {egg}, the onion, {turmeric}, {salt:0.75} and the saffron water and shape small flat cakes.',
    'Fry the cakes, with {onion} inside, in {rapeseed-oil} over medium heat for about 5 minutes a side, in batches, until golden and the egg is set all the way through.',
    'Put {tomato}, {cucumber} and {yoghurt-3-5} in separate small bowls and {flatbread} on a plate; everyone takes what they like. Serve the cakes warm.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the tomato, cucumber and yoghurt apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: { active: 25, total: 50 },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
