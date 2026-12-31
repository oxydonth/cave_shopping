import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'huehnerfrikassee',
  title: {
    en: 'Chicken fricassee with rice',
    de: 'Hühnerfrikassee mit Reis',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chicken-breast',
      grams: 300,
    },
    {
      ingredientId: 'mushrooms',
      grams: 200,
    },
    {
      ingredientId: 'peas-frozen',
      grams: 150,
    },
    {
      ingredientId: 'carrot',
      grams: 150,
    },
    {
      ingredientId: 'milk-1-5',
      grams: 150,
    },
    {
      ingredientId: 'parboiled-rice',
      grams: 140,
    },
    {
      ingredientId: 'butter',
      grams: 22,
    },
    {
      ingredientId: 'wheat-flour',
      grams: 22,
    },
    {
      ingredientId: 'lemon',
      grams: 15,
    },
    {
      ingredientId: 'salt',
      grams: 3,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Do not wash the chicken. Use a separate board and knife for it, and wash them and your hands afterwards.',
    'Simmer {chicken-breast} in salted water with {salt:0.5} for about 18 minutes, until the centre has had 70 °C for 2 minutes, with no pink and clear juices. Lift out, cut into pieces and keep the broth.',
    'Boil {parboiled-rice} in salted water with {salt:0.25} (more to taste) as long as the pack says, then drain.',
    'Dice the carrots and slice the mushrooms. Fry {mushrooms} and {carrot} in {butter} for 5 minutes, stir in {wheat-flour} for 1 minute.',
    'Whisk in {milk-1-5} and one cup of broth, add {peas-frozen} and simmer for 8 minutes until thick.',
    'Add the chicken, the juice of {lemon}, {black-pepper} and {salt:0.25} and simmer for 2 minutes. Serve with the rice.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. Chill the fricassee within 2 hours too.',
  ],
  minutes: { active: 25, total: 45 },
  leftovers: {
    days: 1,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
