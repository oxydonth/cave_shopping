import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kalam-polo',
  title: {
    en: 'Cabbage rice with small meatballs',
    de: 'Weißkohlreis mit Hackbällchen',
    faLatin: 'Kalam Polo',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'white-cabbage',
      grams: 300,
    },
    {
      ingredientId: 'beef-mince',
      grams: 200,
    },
    {
      ingredientId: 'cucumber',
      grams: 150,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 150,
    },
    {
      ingredientId: 'basmati-rice',
      grams: 140,
    },
    {
      ingredientId: 'tomato',
      grams: 100,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'dill',
      grams: 20,
    },
    {
      ingredientId: 'parsley',
      grams: 20,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 20,
    },
    {
      ingredientId: 'lemon',
      grams: 15,
      raw: true,
      plate: true,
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
      ingredientId: 'turmeric',
      grams: 1.5,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Rinse {basmati-rice} until the water runs almost clear, then soak it in salted water with {salt:0.25} (more to taste) for 30 minutes. Do the chopping in that time.',
    'Shred {white-cabbage}, chop the herbs and onion. Fry the cabbage in {rapeseed-oil:0.3} over medium heat until soft and lightly browned.',
    'Knead {beef-mince} with {onion:0.5}, the garlic, {turmeric:0.5}, {black-pepper} and {salt:0.25} and roll balls about 3 cm across. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Fry the meatballs (they hold {garlic}) with {onion:0.5} and {turmeric:0.5} in {rapeseed-oil:0.3} for about 12 minutes, turning, until the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear.',
    'Bring plenty of water with {salt:0.25} (more to taste) to the boil, add the drained rice and boil for 5 to 7 minutes, until soft outside but firm inside. Drain.',
    'Put {rapeseed-oil:0.4} in a non-stick pot, layer the rice with the cabbage, {dill}, {parsley} and the meatballs, wrap the lid in a cloth and steam on the lowest heat for about 30 minutes.',
    'Slice {cucumber} and {tomato} into separate small bowls and put {lemon} wedges in another; everyone takes what they like.',
    'Serve the rice with the bowls at the table and share the crust in the same way as the rice. Keep leftover cucumber, tomato and lemon apart in the fridge and eat it cold.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour.',
  ],
  minutes: { active: 35, total: 90 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
