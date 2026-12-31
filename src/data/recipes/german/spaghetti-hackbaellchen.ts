import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'spaghetti-hackbaellchen',
  title: {
    en: 'Spaghetti with meatballs in tomato sauce',
    de: 'Spaghetti mit Hackbällchen in Tomatensoße',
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
      grams: 200,
    },
    {
      ingredientId: 'spaghetti',
      grams: 160,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'milk-1-5',
      grams: 40,
    },
    {
      ingredientId: 'breadcrumbs',
      grams: 20,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 20,
    },
    {
      ingredientId: 'parmesan',
      grams: 16,
      raw: true,
      plate: true,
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
    'Chop the onion finely and crush the garlic. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Soak {breadcrumbs} in {milk-1-5} (water does just as well), then knead with {beef-mince}, half of the onion, {black-pepper} and {salt:0.5} and roll small balls with wet hands, to be fried next.',
    'Brown the balls all round in {rapeseed-oil} in a wide pan, about 8 minutes, and take them out.',
    'Fry {onion} in the same pan for 4 minutes, add {garlic} and {tomato-paste} for 1 minute, then {chopped-tomatoes}, {oregano} and {salt:0.25} (more to taste).',
    'Return the balls, cover and simmer for about 12 minutes, until the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear. Cut one open to see.',
    'Meanwhile boil {spaghetti} in water with {salt:0.25} (more to taste) as long as the pack says and drain.',
    'Put {parmesan}, grated, in a small bowl at the table; everyone takes what they like. Serve the pasta with the sauce and meatballs.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder, or freeze then. Keep hot food at 60 °C or more. Keep the cheese apart; reheat the rest until steaming.',
  ],
  minutes: {
    active: 25,
    total: 40,
  },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
