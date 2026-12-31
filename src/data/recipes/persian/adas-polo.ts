import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'adas-polo',
  title: {
    en: 'Lentil rice with raisins and mince',
    de: 'Linsenreis mit Rosinen und Hackfleisch',
    faLatin: 'Adas Polo',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'yoghurt-3-5',
      grams: 200,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 150,
      group: 'main',
    },
    {
      ingredientId: 'basmati-rice',
      grams: 130,
      group: 'rice',
    },
    {
      ingredientId: 'beef-mince',
      grams: 120,
      group: 'main',
    },
    {
      ingredientId: 'brown-lentils-dry',
      grams: 70,
      group: 'rice',
    },
    {
      ingredientId: 'raisins',
      grams: 30,
      plate: true,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 18,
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
      ingredientId: 'cinnamon',
      grams: 1,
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
    'Boil {brown-lentils-dry} in fresh water for about 20 minutes, until tender but not falling apart. Drain.',
    'Fry {onion}, chopped, in {rapeseed-oil:0.4} until golden, add {garlic}, {turmeric} and {cinnamon}, then {beef-mince}. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Break up the mince and fry until the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear. Season with {black-pepper} and {salt:0.5}.',
    'Bring plenty of water with {salt:0.25} (more to taste) to the boil, add the drained rice and boil for 5 to 7 minutes, until soft outside but firm inside. Drain.',
    'Put {rapeseed-oil:0.4} in a non-stick pot, layer rice and lentils in it, drizzle {saffron} water (saffron crushed in hot water) on top, wrap the lid in a cloth and steam on the lowest heat for about 30 minutes.',
    'Fry {raisins} in {rapeseed-oil:0.2} for 1 minute until plump, and serve them in a small bowl at the table.',
    'Spoon {yoghurt-3-5} into a bowl. Serve the rice with the mince and share the crust in the same way as the rice. Keep leftover yoghurt apart in the fridge and eat it cold.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. Chill the mince within 2 hours too.',
  ],
  minutes: { active: 25, total: 90 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
