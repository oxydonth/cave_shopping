import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'nudeln-hacksosse',
  title: {
    en: 'Pasta with mince and tomato sauce',
    de: 'Nudeln mit Hackfleisch-Tomatensoße',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chopped-tomatoes',
      grams: 400,
    },
    {
      ingredientId: 'beef-mince',
      grams: 220,
    },
    {
      ingredientId: 'short-pasta',
      grams: 160,
    },
    {
      ingredientId: 'carrot',
      grams: 100,
    },
    {
      ingredientId: 'onion',
      grams: 80,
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
      grams: 8,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'oregano',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Dice the onion and carrot finely and crush the garlic. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Fry {beef-mince} with {onion} and {carrot} in {rapeseed-oil} for about 6 minutes, breaking it up, until no pink is left.',
    'Add {garlic}, {tomato-paste}, {chopped-tomatoes}, {oregano}, {black-pepper} and {salt:0.5} (more to taste). Simmer for about 10 minutes, until the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear.',
    'Meanwhile boil {short-pasta} in water with {salt:0.5} (more to taste) as long as the pack says, then drain. Serve with the sauce.',
    'Leftovers: fill shallow boxes and get them into the fridge within 2 hours, at 7 °C or colder. Until then or at the table, hot food stays at 60 °C or more. Reheat until steaming.',
  ],
  minutes: {
    active: 20,
    total: 25,
  },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
