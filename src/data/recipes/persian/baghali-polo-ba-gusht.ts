import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'baghali-polo-ba-gusht',
  title: {
    en: 'Dill and broad bean rice with beef',
    de: 'Dill-Bohnen-Reis mit Rindfleisch',
    faLatin: 'Baghali Polo ba Gusht',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'beef-stewing',
      grams: 240,
      group: 'main',
    },
    {
      ingredientId: 'broad-beans-frozen',
      grams: 200,
      group: 'rice',
    },
    {
      ingredientId: 'basmati-rice',
      grams: 150,
      group: 'rice',
    },
    {
      ingredientId: 'yoghurt-3-5',
      grams: 150,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 150,
      group: 'main',
    },
    {
      ingredientId: 'dill',
      grams: 50,
      group: 'rice',
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 22,
      group: 'main',
    },
    {
      ingredientId: 'garlic',
      grams: 8,
      group: 'main',
    },
    {
      ingredientId: 'salt',
      grams: 4,
      group: 'main',
    },
    {
      ingredientId: 'turmeric',
      grams: 1.5,
      group: 'main',
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
      group: 'main',
    },
    {
      ingredientId: 'saffron',
      grams: 0.1,
      group: 'main',
    },
  ],
  steps: [
    'Rinse {basmati-rice} until the water runs almost clear, then soak it in salted water with {salt:0.25} (more to taste) for 30 minutes. Do the chopping in that time.',
    'Fry {onion}, chopped, in {rapeseed-oil:0.4} until golden, add {garlic} and {turmeric}, then brown {beef-stewing} in large cubes.',
    'Add hot water to just cover, {black-pepper} and {salt:0.5}, cover and simmer for about 2 hours, until the meat falls apart. Lamb shanks are the classic choice.',
    'Bring plenty of water with {salt:0.25} (more to taste) to the boil, add the drained rice and boil for 5 to 7 minutes, until soft outside but firm inside. Drain.',
    'Boil {broad-beans-frozen} for 3 minutes, drain, and slip off the tough skins if you like. Note: broad beans are not for people with G6PD deficiency (favism).',
    'Put {rapeseed-oil:0.6} in a non-stick pot, layer the rice with the beans and {dill}, wrap the lid in a cloth and steam on the lowest heat for about 35 minutes.',
    'Crush {saffron}, soak it in hot water and pour it over a little of the steamed rice.',
    'Spoon {yoghurt-3-5} into a bowl at the table. Serve the rice with the meat and its juices, and share the crust in the same way as the rice. Keep leftover yoghurt apart in the fridge and eat it cold.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. Chill the meat within 2 hours too.',
  ],
  minutes: { active: 30, total: 150 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
