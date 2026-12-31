// Invented people, foods and dishes. Nothing here describes a real household, and the
// numbers per 100 g are round guesses, not from any table.
import type {
  Aisle,
  Id,
  Ingredient,
  Label,
  Person,
  PersonProfile,
  Pot,
  Recipe,
  Settings,
  Shop,
  Slot,
} from '../../domain/types.ts';

type Food = [
  id: Id,
  de: string,
  en: string,
  aisle: Aisle,
  kcal: number,
  protein: number,
  pack: number,
  more?: {
    labels?: Label[];
    family?: string;
    stockUp?: true;
    closed?: number;
    frozen?: number;
    edible?: number;
  },
];

const FOODS: Food[] = [
  ['carrot', 'Möhren', 'Carrots', 'produce', 40, 1, 1000],
  ['onion', 'Zwiebeln', 'Onions', 'produce', 40, 1, 1000, { family: 'onion', closed: 30 }],
  ['red-onion', 'Rote Zwiebeln', 'Red onions', 'produce', 40, 1, 500, { family: 'onion', closed: 30 }],
  ['pepper', 'Paprika', 'Peppers', 'produce', 30, 1, 500],
  ['mushroom', 'Champignons', 'Mushrooms', 'produce', 20, 3, 400],
  ['fennel', 'Fenchel', 'Fennel', 'produce', 25, 2, 500],
  ['radish', 'Radieschen', 'Radishes', 'produce', 15, 1, 200],
  ['apple', 'Äpfel', 'Apples', 'produce', 55, 0, 1000, { family: 'apple' }],
  ['parsley', 'Petersilie', 'Parsley', 'produce', 40, 4, 40, { closed: 4 }],
  ['bread', 'Roggenbrot', 'Rye bread', 'bakery', 220, 6, 500, { labels: ['gluten'], closed: 4 }],
  [
    'chicken',
    'Hähnchenschenkel',
    'Chicken thighs',
    'meat',
    180,
    18,
    600,
    { labels: ['meat'], closed: 2, frozen: 90, edible: 0.7 },
  ],
  ['trout', 'Forelle', 'Trout', 'fish', 120, 20, 300, { labels: ['fish'], closed: 1 }],
  ['egg', 'Eier', 'Eggs', 'dairy', 140, 13, 360, { labels: ['egg'], closed: 21 }],
  ['yoghurt', 'Joghurt', 'Yoghurt', 'dairy', 65, 4, 500, { labels: ['lactose'], family: 'yoghurt' }],
  ['hard-cheese', 'Bergkäse', 'Mountain cheese', 'dairy', 390, 27, 200, { labels: ['lactose'], closed: 30 }],
  [
    'yoghurt-lactose-free',
    'Laktosefreier Joghurt',
    'Lactose-free yoghurt',
    'dairy',
    65,
    4,
    500,
    { labels: ['lactose'], family: 'yoghurt' },
  ],
  ['rice', 'Basmatireis', 'Basmati rice', 'grains', 350, 8, 1000, { family: 'rice', closed: 365 }],
  ['barley', 'Perlgraupen', 'Pearl barley', 'grains', 340, 10, 500, { labels: ['gluten'], closed: 365 }],
  ['lentils', 'Linsen', 'Lentils', 'grains', 310, 24, 500, { family: 'lentils', closed: 365 }],
  ['oats', 'Haferflocken', 'Rolled oats', 'breakfast', 370, 13, 500, { labels: ['gluten'], closed: 180 }],
  [
    'noodles',
    'Reshteh-Nudeln',
    'Reshteh noodles',
    'speciality',
    350,
    11,
    500,
    { labels: ['gluten'], stockUp: true, closed: 365 },
  ],
  [
    'chickpeas',
    'Kichererbsen (Dose)',
    'Chickpeas (tin)',
    'cans',
    120,
    7,
    240,
    { family: 'chickpeas', closed: 700 },
  ],
  ['tomatoes', 'Tomaten (Dose)', 'Tomatoes (tin)', 'cans', 25, 1, 400, { family: 'tomato', closed: 700 }],
  // The foods of WP2's `VINEGAR`, for the question that alcohol brings.
  ['wine-vinegar', 'Weinessig', 'Wine vinegar', 'oils', 25, 0, 750, { closed: 365 }],
  ['mustard', 'Senf', 'Mustard', 'oils', 110, 6, 200, { closed: 365 }],
  ['mayonnaise', 'Mayonnaise', 'Mayonnaise', 'oils', 750, 1, 250, { labels: ['egg'], closed: 180 }],
  ['gherkins', 'Gewürzgurken', 'Gherkins', 'cans', 32, 1, 360, { closed: 700 }],
  ['capers', 'Kapern', 'Capers', 'cans', 22, 2, 60, { closed: 700 }],
  ['red-cabbage-jar', 'Rotkohl im Glas', 'Red cabbage (jar)', 'cans', 56, 1, 680, { closed: 700 }],
  ['walnuts', 'Walnüsse', 'Walnuts', 'nuts', 650, 15, 200, { labels: ['nuts'], closed: 180 }],
  ['oil', 'Rapsöl', 'Rapeseed oil', 'oils', 880, 0, 1000, { closed: 365 }],
  ['barberry', 'Berberitzen', 'Barberries', 'speciality', 280, 4, 100, { stockUp: true, closed: 365 }],
];

/** What lactose-free.md says about them. */
const DAIRY: Record<Id, Pick<Ingredient, 'lactose' | 'versionOf'>> = {
  'hard-cheese': { lactose: 'ripened' },
  'yoghurt-lactose-free': { lactose: 'free', versionOf: 'yoghurt' },
};

export const ingredients: ReadonlyMap<Id, Ingredient> = new Map(
  FOODS.map(([id, de, en, aisle, kcal, protein, pack, more]) => [
    id,
    {
      id,
      name: { de, en },
      source: { kind: 'other', ref: 'invented' },
      per100g: { kcal, protein, fat: 0, carbs: 0, fibre: 0, alcohol: 0 },
      edibleShare: more?.edible ?? 1,
      packs: [{ grams: pack, label: `${pack} g` }],
      keepsDays: {
        closed: more?.closed ?? 7,
        opened: Math.min(more?.closed ?? 3, 3),
        ...(more?.frozen && { frozen: more.frozen }),
      },
      aisle,
      stockUp: more?.stockUp ?? false,
      labels: more?.labels ?? [],
      ...(more?.family && { family: more.family }),
      ...DAIRY[id],
    },
  ]),
);

type Item = [ingredientId: Id, grams: number, more?: { group?: string; raw?: true; plate?: true }];

function recipe(
  id: Id,
  en: string,
  de: string,
  slots: Slot[],
  total: number,
  items: Item[],
  more?: Partial<Recipe> & { faLatin?: string },
): [Id, Recipe] {
  const { faLatin, ...rest } = more ?? {};
  return [
    id,
    {
      id,
      title: { en, de, ...(faLatin && { faLatin }) },
      cuisine: faLatin ? 'persian' : 'other',
      slots,
      items: items.map(([ingredientId, grams, extra]) => ({ ingredientId, grams, ...extra })),
      steps: ['Cut everything into pieces.', 'Cook it gently until done.', 'Season and serve.'],
      minutes: { active: Math.min(total, 20), total },
      leftovers: { days: 2, freezable: true },
      cookEarly: false,
      ...rest,
    },
  ];
}

export const recipes: ReadonlyMap<Id, Recipe> = new Map([
  recipe('porridge', 'Apple porridge', 'Apfel-Porridge', ['breakfast'], 10, [
    ['oats', 140],
    ['yoghurt', 200],
    ['apple', 200, { raw: true }],
    ['walnuts', 30, { plate: true }],
  ]),
  recipe('egg-bread', 'Bread and egg', 'Brot mit Ei', ['breakfast', 'snack'], 10, [
    ['bread', 200],
    ['egg', 240],
    ['radish', 100, { raw: true, plate: true }],
  ]),
  recipe('lentil-soup', 'Lentil soup', 'Linsensuppe', ['lunch', 'dinner'], 40, [
    ['lentils', 180],
    ['carrot', 250],
    ['onion', 100],
    ['oil', 20],
    ['parsley', 20, { raw: true, plate: true }],
  ]),
  recipe('barley-risotto', 'Barley and mushroom pot', 'Graupentopf mit Pilzen', ['lunch', 'dinner'], 45, [
    ['barley', 160],
    ['mushroom', 400],
    ['onion', 100],
    ['hard-cheese', 60, { plate: true }],
    ['oil', 20],
  ]),
  recipe('chicken-tray', 'Chicken and pepper tray', 'Hähnchenblech mit Paprika', ['dinner'], 60, [
    ['chicken', 600],
    ['pepper', 500],
    ['red-onion', 150],
    ['rice', 150, { group: 'rice' }],
    ['oil', 20],
  ]),
  recipe(
    'adas-polo',
    'Lentil rice',
    'Linsenreis',
    ['dinner', 'lunch'],
    70,
    [
      ['rice', 180, { group: 'rice' }],
      ['lentils', 100, { group: 'rice' }],
      ['chicken', 300, { group: 'main' }],
      ['onion', 200, { group: 'main' }],
      ['barberry', 20, { plate: true }],
    ],
    { faLatin: 'Adas Polo' },
  ),
  recipe(
    'ash',
    'Herb and noodle soup',
    'Kräutersuppe mit Nudeln',
    ['lunch', 'dinner'],
    90,
    [
      ['noodles', 100],
      ['chickpeas', 240],
      ['lentils', 80],
      ['parsley', 80],
      ['yoghurt', 100, { plate: true }],
    ],
    { faLatin: 'Ash-e Reshteh', prepAhead: { hours: 8, text: 'Soak the lentils.' } },
  ),
  recipe(
    'trout-fennel',
    'Trout on fennel',
    'Forelle auf Fenchel',
    ['dinner'],
    35,
    [
      ['trout', 300],
      ['fennel', 500],
      ['tomatoes', 400],
      ['oil', 20],
    ],
    { leftovers: { days: 0, freezable: false }, cookEarly: true },
  ),
]);

const person = (id: Id, dailyKcal: number, avoids: Person['avoids'], excluded: Label[]): Person => ({
  id,
  dailyKcal,
  proteinMinG: 80,
  bufferKcal: 150,
  slotShares: { breakfast: 0.25, lunch: 0.35, dinner: 0.4, snack: 0 },
  excludedLabels: excluded,
  excludedRecipes: [],
  avoids,
  usual: {},
});

export const people: Person[] = [
  person('person-a', 2300, [{ what: { ingredientId: 'radish' }, when: 'raw' }], []),
  person('person-b', 1900, [], []),
];

export const profiles: PersonProfile[] = [
  { personId: 'person-a', displayName: 'Robin', language: 'en', rulesAnswered: true },
  { personId: 'person-b', displayName: 'Kim', language: 'en', rulesAnswered: true },
];

export const settings: Settings = {
  shoppingWeekday: 6,
  aisleOrder: [],
  holidayRegion: null,
  timeLimits: {},
  monthlyBudgetCents: null,
  secondShopCents: 800,
  spoilWeight: 2,
  freezerWeek: null,
  freezerGrams: 1500,
  usualChain: null,
  receiptPrices: 'predicted',
  onlineLookup: false,
};

export const shops: Shop[] = [
  { chain: 'aldi', name: 'Aldi', isOn: true, hasCard: false, hasApp: false },
  { chain: 'kaufland', name: 'Kaufland', isOn: true, hasCard: true, hasApp: false },
];

export const pots: Pot[] = [
  { id: 'pot-large', name: 'Large pot', emptyGrams: 1450 },
  { id: 'pot-small', name: 'Small pot', emptyGrams: 820 },
];
