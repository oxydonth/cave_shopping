import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kuku-sabzi',
  title: {
    en: 'Baked herb omelette with walnuts and flatbread',
    de: 'Kräuter-Omelett aus dem Ofen',
    faLatin: 'Kuku Sabzi',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'egg',
      grams: 275,
    },
    {
      ingredientId: 'yoghurt-3-5',
      grams: 150,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'flatbread',
      grams: 120,
      plate: true,
    },
    {
      ingredientId: 'parsley',
      grams: 80,
    },
    {
      ingredientId: 'radish',
      grams: 80,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'coriander-leaf',
      grams: 50,
    },
    {
      ingredientId: 'dill',
      grams: 40,
    },
    {
      ingredientId: 'chives',
      grams: 40,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 22,
    },
    {
      ingredientId: 'walnuts',
      grams: 20,
    },
    {
      ingredientId: 'barberries',
      grams: 12,
    },
    {
      ingredientId: 'wheat-flour',
      grams: 10,
    },
    {
      ingredientId: 'salt',
      grams: 4,
    },
    {
      ingredientId: 'baking-powder',
      grams: 3,
    },
    {
      ingredientId: 'turmeric',
      grams: 1.5,
    },
  ],
  steps: [
    'Heat the oven to 190 °C. Wash and dry the herbs well and chop them very finely. Chop the walnuts coarsely.',
    'Brush a lined oven dish, about 20 cm wide, with {rapeseed-oil}.',
    'Beat {egg} with {wheat-flour}, {baking-powder}, {turmeric} and {salt}. Stir in {parsley}, {coriander-leaf}, {dill}, {chives}, {walnuts} and {barberries}, pour into the dish and bake at once.',
    'Bake for 25 to 30 minutes, until the middle is firm and the egg is set all the way through. The classic way is to fry it in a pan; the oven needs less oil.',
    'Put {yoghurt-3-5} and {radish} in separate small bowls and {flatbread} on a plate; everyone takes what they like. Serve the kuku cut into wedges.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the yoghurt and radish apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: { active: 25, total: 50 },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: false,
} satisfies Recipe;
