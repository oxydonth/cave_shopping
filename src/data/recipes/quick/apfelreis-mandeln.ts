import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'apfelreis-mandeln',
  title: {
    en: 'Apple rice with almonds',
    de: 'Apfelreis mit Mandeln',
  },
  cuisine: 'german',
  slots: ['breakfast'],
  items: [
    {
      ingredientId: 'apple',
      grams: 300,
    },
    {
      ingredientId: 'round-rice',
      grams: 110,
    },
    {
      ingredientId: 'almonds',
      grams: 40,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'raisins',
      grams: 20,
    },
    {
      ingredientId: 'honey',
      grams: 10,
    },
    {
      ingredientId: 'lemon',
      grams: 10,
    },
    {
      ingredientId: 'cinnamon',
      grams: 1,
    },
    {
      ingredientId: 'salt',
      grams: 0.5,
    },
  ],
  steps: [
    'Peel the apples and cut them into small pieces. Rinse the raisins.',
    'Put {round-rice} and {salt} in a pan with water two finger widths above the rice, bring to the boil and simmer for 10 minutes, stirring now and then.',
    'Add {apple}, {raisins}, {cinnamon}, {honey} and {lemon} juice and cook on low heat for about 12 minutes, until the rice is soft.',
    'Put {almonds} in a small bowl at the table; everyone takes what they like.',
    'Rice leftovers: never leave them in the pot. Spread them flat in a shallow box, into the fridge within 1 hour, eat within 24 hours and reheat only once, until steaming.',
  ],
  minutes: {
    active: 10,
    total: 30,
  },
  leftovers: {
    days: 1,
    freezable: false,
  },
  cookEarly: false,
} satisfies Recipe;
