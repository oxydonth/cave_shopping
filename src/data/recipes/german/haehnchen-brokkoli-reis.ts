import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'haehnchen-brokkoli-reis',
  title: {
    en: 'Rice with chicken, broccoli and carrots',
    de: 'Reis mit Hähnchen, Brokkoli und Möhren',
  },
  cuisine: 'german',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'chicken-breast',
      grams: 280,
    },
    {
      ingredientId: 'broccoli',
      grams: 300,
    },
    {
      ingredientId: 'parboiled-rice',
      grams: 150,
    },
    {
      ingredientId: 'carrot',
      grams: 150,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 20,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'turmeric',
      grams: 2,
    },
    {
      ingredientId: 'black-pepper',
      grams: 0.5,
    },
  ],
  steps: [
    'Put a kettle of water on. Boil {parboiled-rice} with {salt:0.25} (more to taste) as long as the pack says, about 18 minutes.',
    'Meanwhile cut the broccoli into small florets and dice the onion and carrots. Do not wash the chicken. Use a separate board and knife for it, and wash them and your hands afterwards.',
    'Fry {chicken-breast} in thin strips with {onion} and {carrot} in {rapeseed-oil} for 8 minutes. Add {turmeric}, {salt:0.75}, {black-pepper} and a splash of water.',
    'Add {broccoli}, cover and cook for 5 minutes, until the centre of the chicken has had 70 °C for 2 minutes, with no pink and clear juices. Serve over the drained rice.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming. To freeze, do it within that same hour. The chicken goes into the box with the rice.',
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
