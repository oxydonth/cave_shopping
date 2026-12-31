import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'ghormeh-sabzi',
  title: {
    en: 'Herb stew with beef and beans, rice',
    de: 'Kräuter-Rindfleisch-Schmortopf mit Reis',
    faLatin: 'Ghormeh Sabzi',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'beef-stewing',
      grams: 220,
      group: 'main',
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
      ingredientId: 'kidney-beans-can',
      grams: 120,
      group: 'main',
    },
    {
      ingredientId: 'parsley',
      grams: 120,
      group: 'main',
    },
    {
      ingredientId: 'leek',
      grams: 120,
      group: 'main',
    },
    {
      ingredientId: 'spinach-frozen',
      grams: 100,
      group: 'main',
    },
    {
      ingredientId: 'coriander-leaf',
      grams: 60,
      group: 'main',
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 28,
      group: 'main',
    },
    {
      ingredientId: 'dried-lime',
      grams: 12,
      group: 'main',
    },
    {
      ingredientId: 'garlic',
      grams: 8,
      group: 'main',
    },
    {
      ingredientId: 'dried-fenugreek-leaf',
      grams: 4,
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
  ],
  steps: [
    'Finely chop the parsley, coriander and leek. Thaw the spinach, squeeze it out and chop it. Dice the onion, crush the garlic and pierce {dried-lime} a few times with a knife tip.',
    'Fry {onion} in {rapeseed-oil:0.4} in a heavy pot over medium heat until golden. Add {garlic} and {turmeric}, then {beef-stewing} cut into small cubes, and fry until browned all round.',
    'Pour in hot water to about two finger widths above the meat, add {black-pepper}, cover and simmer gently.',
    'Meanwhile fry {parsley}, {coriander-leaf}, {leek} and {spinach-frozen} in {rapeseed-oil:0.4} in a wide non-stick pan over low heat, stirring often, for about 25 minutes until very dark. Add {dried-fenugreek-leaf} for the last minute so that it does not burn.',
    'Add the herbs, the pierced limes and {kidney-beans-can}, rinsed, to the pot. Simmer covered on low heat for about 2 hours, until the meat falls apart; top up with water if needed. Season with {salt:0.5}. Lamb is the classic choice instead of beef.',
    'With less oil than usual, little collects on top: the sign that it is done is meat that falls apart and a thick, dark sauce.',
    'Rinse {basmati-rice} until the water runs almost clear. About 45 minutes before the stew is ready, boil it in plenty of water with {salt:0.5} (more to taste) until soft outside but firm inside, then drain.',
    'Put {rapeseed-oil:0.2} in the pot, heap the rice in, wrap the lid in a cloth and steam on the lowest heat for about 35 minutes. Divide the crust in the same way as the rice.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. Stew: into the fridge within 2 hours; reheat until it simmers.',
  ],
  minutes: { active: 40, total: 180 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
