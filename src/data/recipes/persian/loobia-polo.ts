import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'loobia-polo',
  title: {
    en: 'Green bean rice with mince',
    de: 'Grüne-Bohnen-Reis mit Hackfleisch',
    faLatin: 'Loobia Polo',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'green-beans-frozen',
      grams: 300,
    },
    {
      ingredientId: 'beef-mince',
      grams: 180,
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
      ingredientId: 'cucumber',
      grams: 100,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'tomato-paste',
      grams: 40,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 24,
    },
    {
      ingredientId: 'lemon',
      grams: 10,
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
      ingredientId: 'cinnamon',
      grams: 1,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Rinse {basmati-rice} until the water runs almost clear, then soak it in salted water with {salt:0.25} (more to taste) for 30 minutes. Do the chopping in that time.',
    'Fry {onion}, chopped, in {rapeseed-oil:0.5} until golden, add {garlic}, {turmeric} and {cinnamon}, then {beef-mince}. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Fry the mince until no pink is left, then add {tomato-paste} and fry it for 2 minutes.',
    'Add {green-beans-frozen}, {black-pepper}, {salt:0.5} and half a cup of water. Simmer covered for 15 to 20 minutes, until the beans are soft, never raw, and the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear.',
    'Bring plenty of water with {salt:0.25} (more to taste) to the boil, add the drained rice and boil for 5 to 7 minutes, until soft outside but firm inside. Drain.',
    'Put {rapeseed-oil:0.5} in a non-stick pot, layer rice and bean mixture alternately, wrap the lid in a cloth and steam on the lowest heat for about 30 minutes.',
    'Cut {tomato} and {cucumber} into separate small bowls and put {lemon} wedges in another; everyone takes what they like.',
    'Serve the rice with the bowls at the table and share the crust in the same way as the rice. Keep leftover tomato, cucumber and lemon apart in the fridge and eat it cold.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour.',
  ],
  minutes: { active: 30, total: 90 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
