import type { Recipe } from '../../../domain/types.ts';

export default {
  id: 'kotlet',
  title: {
    en: 'Potato and beef patties with bread and salad',
    de: 'Kartoffel-Hackfleisch-Frikadellen',
    faLatin: 'Kotlet',
  },
  cuisine: 'persian',
  slots: ['lunch', 'dinner'],
  items: [
    {
      ingredientId: 'potato-floury',
      grams: 280,
    },
    {
      ingredientId: 'beef-mince',
      grams: 220,
    },
    {
      ingredientId: 'tomato',
      grams: 200,
      raw: true,
      plate: true,
    },
    {
      ingredientId: 'flatbread',
      grams: 120,
      plate: true,
    },
    {
      ingredientId: 'gherkins',
      grams: 100,
      plate: true,
    },
    {
      ingredientId: 'onion',
      grams: 80,
    },
    {
      ingredientId: 'egg',
      grams: 55,
    },
    {
      ingredientId: 'rapeseed-oil',
      grams: 24,
    },
    {
      ingredientId: 'parsley',
      grams: 15,
      raw: true,
      plate: true,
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
    'Boil {potato-floury} whole in salted water with {salt:0.25} (more to taste) for about 25 minutes, until soft. Drain, peel and mash.',
    'Grate the onion and squeeze out its juice. Keep a separate board and knife for the raw meat, and wash hands, board and knife afterwards.',
    'Knead the potatoes with {beef-mince}, {egg}, the grated onion, {turmeric}, {black-pepper} and {salt:0.75} into a smooth dough and shape flat ovals.',
    'Fry the patties, which hold {onion}, in {rapeseed-oil} in a wide non-stick pan over medium-low heat for 6 to 8 minutes a side, in batches, until the centre has had 70 °C for 2 minutes, no pink is left and the juices run clear.',
    'Slice {tomato} into its own bowl and {gherkins} into another; put {parsley} in a third. Everyone takes what they like.',
    'Serve the patties warm, with {flatbread} on a plate beside them.',
    'Leftovers: into shallow boxes and the fridge within 2 hours, at 7 °C or colder; hot food stays at 60 °C or more until then. Pack the tomato, gherkins and parsley apart and eat it cold; reheat only the rest, until steaming.',
  ],
  minutes: { active: 35, total: 50 },
  leftovers: {
    days: 2,
    freezable: true,
  },
  cookEarly: true,
} satisfies Recipe;
