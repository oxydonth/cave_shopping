import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'gefuellte-paprika',
  title: {
    en: 'Stuffed peppers with rice',
    de: 'Gefüllte Paprika',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'bell-pepper',
      grams: 400,
    },
    {
      ingredientId: 'chopped-tomatoes',
      grams: 300,
    },
    {
      ingredientId: 'beef-mince',
      grams: 220,
    },
    {
      ingredientId: 'parboiled-rice',
      grams: 120,
    },
    {
      ingredientId: 'onion',
      grams: 100,
    },
    {
      ingredientId: 'yoghurt-3-5',
      grams: 100,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 20,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 12,
    },
    {
      ingredientId: 'garlic',
      grams: 5,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'sweet-paprika',
      grams: 3,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Heat the oven to 200 °C. Boil {parboiled-rice} in water, salted to taste, for 8 minutes and drain.',
    'Cut the tops off the peppers and take out the seeds. Dice the onion and crush the garlic. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Fry {onion} in {rapeseed-oil} until soft, add {garlic}, {tomato-paste} and {sweet-paprika} for 1 minute, then take off the stove and cool a little.',
    'Knead the onion mixture with {beef-mince}, the rice, {black-pepper} and {salt:0.75}. Fill the peppers with it; shape any filling left over into small balls.',
    'Put {chopped-tomatoes} with {salt:0.25} in a deep oven dish, stand {bell-pepper} in it, put the balls around them, cover and bake for about 45 minutes, until the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear.',
    'Put {yoghurt-3-5} in a small bowl at the table; everyone takes what they like. Keep leftover yoghurt apart in the fridge and eat it cold.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour.',
  ],
  minutes: { active: 25, total: 70 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
