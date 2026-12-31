import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'bratkartoffeln-spiegelei',
  title: {
    en: 'Fried potatoes with fried egg and gherkins',
    de: 'Bratkartoffeln mit Spiegelei und Gewürzgurken',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-waxy',
      grams: 750,
    },
    {
      ingredientId: 'egg',
      grams: 220,
      plate: true,
    },
    {
      ingredientId: 'gherkins',
      grams: 150,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 120,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 28,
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
      ingredientId: 'caraway',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Peel the potatoes and cut them into thin slices or small cubes; dry them well. Dice the onion.',
    'Fry {potato-waxy} in {rapeseed-oil:0.75} in a wide pan, covered, over medium heat for 10 minutes, turning now and then.',
    'Add {onion}, {caraway}, {marjoram}, {salt} and {black-pepper} and fry uncovered for about 23 minutes, turning now and then, until golden and soft.',
    'In a second pan fry {egg} in {rapeseed-oil:0.25}, covered, until set all the way through, and put them on a plate.',
    'Put {gherkins} in a small bowl. Serve the potatoes, and at the table everyone takes egg and gherkins as they like.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the gherkins apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: { active: 35, total: 45 },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
