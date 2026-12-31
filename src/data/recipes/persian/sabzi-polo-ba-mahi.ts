import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'sabzi-polo-ba-mahi',
  title: {
    en: 'Herb rice with fish',
    de: 'Kräuterreis mit Fisch',
    faLatin: 'Sabzi Polo ba Mahi',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'saithe-frozen',
      grams: 350,
      group: 'main',
    },
    {
      ingredientId: 'basmati-rice',
      grams: 150,
      group: 'rice',
    },
    {
      ingredientId: 'parsley',
      grams: 50,
      group: 'rice',
    },
    {
      ingredientId: 'coriander-leaf',
      grams: 40,
      group: 'rice',
    },
    {
      ingredientId: 'dill',
      grams: 30,
      group: 'rice',
    },
    {
      ingredientId: 'chives',
      grams: 30,
      group: 'rice',
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 28,
      group: 'main',
    },
    {
      ingredientId: 'lemon',
      grams: 20,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'wheat-flour',
      grams: 12,
      group: 'main',
    },
    {
      ingredientId: 'garlic',
      grams: 8,
      group: 'rice',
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
      ingredientId: 'saffron',
      grams: 0.1,
      group: 'main',
    },
  ],
  steps: [
    'Rinse {basmati-rice} until the water runs almost clear, then soak it in salted water with {salt:0.25} (more to taste) for 30 minutes. Do the chopping in that time.',
    'Thaw {saithe-frozen} in the fridge or in cold water in a bag, pat it dry. Finely chop the herbs.',
    'Bring plenty of water with {salt:0.25} (more to taste) to the boil, add the drained rice and boil for 5 to 7 minutes, until soft outside but firm inside. Drain.',
    'Put {rapeseed-oil:0.5} in a non-stick pot, layer the rice with {parsley}, {coriander-leaf}, {dill}, {chives} and {garlic}, wrap the lid in a cloth and steam on the lowest heat for about 30 minutes.',
    'Crush {saffron}, soak it in hot water and pour it over a little of the rice.',
    'Mix {wheat-flour} with {turmeric} and {salt:0.5} on a plate and turn the fish in it. Throw away the rest and wash the plate and your hands.',
    'Fry the fish in {rapeseed-oil:0.5} over medium heat for 3 to 4 minutes a side, until it is opaque all through and flakes easily.',
    'Put {lemon} wedges in their own bowl at the table. Serve the fish with the herb rice and share the crust in the same way as the rice.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. Chill the fish within 2 hours and eat it the next day at the latest.',
  ],
  minutes: { active: 35, total: 85 },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
