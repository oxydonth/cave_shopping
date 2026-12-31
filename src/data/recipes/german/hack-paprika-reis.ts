import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'hack-paprika-reis',
  title: {
    en: 'Mince and pepper rice pan',
    de: 'Reispfanne mit Hackfleisch und Paprika',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'bell-pepper',
      grams: 300,
    },
    {
      ingredientId: 'beef-mince',
      grams: 220,
    },
    {
      ingredientId: 'chopped-tomatoes',
      grams: 200,
    },
    {
      ingredientId: 'parboiled-rice',
      grams: 140,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 15,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 10,
    },
    {
      ingredientId: 'garlic',
      grams: 6,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'sweet-paprika',
      grams: 4,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Put a kettle of water on. Boil {parboiled-rice} with {salt:0.25} (more to taste) as long as the pack says, about 18 minutes, then drain.',
    'Meanwhile cut the peppers into small cubes, chop the onion and crush the garlic. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Fry {beef-mince} with {onion} in {rapeseed-oil}, breaking it up, for 5 minutes. Add {bell-pepper}, {garlic}, {tomato-paste} and {sweet-paprika} and fry for 2 minutes.',
    'Add {chopped-tomatoes}, {salt:0.75} and {black-pepper}. Simmer for 8 minutes, until the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear. Stir in the rice.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. The mince goes into the box with the rice.',
  ],
  minutes: {
    active: 20,
    total: 25,
  },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
