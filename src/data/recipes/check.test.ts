import { describe, expect, it } from 'vitest';
import type { Id, Ingredient, Recipe } from '../../domain/types.ts';
import { checkRecipe, CLASSES, RULES, WORDS_EN } from './check.ts';
import type { Classes, ExpectedRow, RecipeRuleName, RuleContext } from './check.ts';

// Invented foods: no value here is a real one.
function food(id: string, en: string, de: string, kcal: number, more: Partial<Ingredient> = {}): Ingredient {
  return {
    id,
    name: { en, de },
    source: { kind: 'other', ref: 'invented' },
    per100g: { kcal, protein: 0, fat: 0, carbs: 0, fibre: 0, alcohol: 0 },
    edibleShare: 1,
    packs: [],
    keepsDays: { closed: 30, opened: 5 },
    aisle: 'produce',
    stockUp: false,
    labels: [],
    ...more,
  };
}
const FOODS = [
  food('root', 'Root', 'Wurzel', 40),
  food('leaf', 'Leaf', 'Blatt', 20),
  food('grain', 'Grain', 'Korn', 350, { aisle: 'grains', labels: ['gluten'] }),
  food('bread', 'Bread', 'Brot', 250, { aisle: 'bakery' }),
  food('oil', 'Oil', 'Öl', 900, { aisle: 'oils' }),
  food('salt', 'Salt', 'Salz', 0, { aisle: 'spices' }),
  food('pulse', 'Pulse', 'Hülse', 300, { aisle: 'grains' }),
  food('yolk', 'Yolk egg', 'Dotterei', 150, { aisle: 'dairy' }),
  food('moss', 'Moss', 'Moos', 10),
  food('pebble', 'Pebble egg', 'Kieselei', 100, { gramsPerPiece: 50, pieceStep: 1, aisle: 'dairy' }),
  food('shank', 'Shank', 'Haxe', 150, {
    rawAnimal: true,
    aisle: 'meat',
    keepsDays: { closed: 2, opened: 1 },
  }),
];
const ingredients = new Map(FOODS.map((f) => [f.id, f]));
const set = (...ids: Id[]) => new Set(ids);
const classes: Classes = {
  canBeRaw: set('root', 'leaf'),
  seasoning: set('salt'),
  fat: set('oil'),
  rice: set('grain'),
  dryBeans: set('pulse'),
  egg: set('yolk'),
};

const good: Recipe = {
  id: 'sample',
  title: { en: 'Root pot with leaf', de: 'Wurzeltopf mit Blatt' },
  cuisine: 'other',
  slots: ['lunch', 'dinner'],
  items: [
    { ingredientId: 'root', grams: 400 },
    { ingredientId: 'grain', grams: 200 },
    { ingredientId: 'oil', grams: 20 },
    { ingredientId: 'leaf', grams: 100, raw: true, plate: true },
    { ingredientId: 'salt', grams: 4 },
  ],
  steps: [
    'Wash the vegetables and cut them into cubes of 2 cm.',
    'Fry {root} in {oil} over medium heat for 2 minutes.',
    'Add {grain}, water and {salt} and simmer until soft.',
    'Serve {leaf} in its own bowl at the table.',
  ],
  minutes: { active: 10, total: 30 },
  leftovers: { days: 1, freezable: true },
  cookEarly: false,
};
const row: ExpectedRow = {
  folder: 'german',
  cuisine: 'other',
  title: good.title,
  slots: ['dinner', 'lunch'],
  items: [
    ['root', 400],
    ['grain', 200],
    ['oil', 20],
    ['leaf', 100, 'rp'],
    ['salt', 4],
  ],
  band: [500, 600], // 530 kcal
  minutes: good.minutes,
  leftovers: good.leftovers,
  labels: ['gluten'],
  cookEarly: false,
};
const ctx: RuleContext = { ingredients, words: WORDS_EN, classes, expected: { sample: row } };

const change = (over: Partial<Recipe>): Recipe => ({ ...good, ...over });
const item = (id: string, over: object) =>
  change({ items: good.items.map((i) => (i.ingredientId === id ? { ...i, ...over } : i)) });
const also = (more: Recipe['items'][number], step?: string) =>
  change({ items: [...good.items, more], steps: step ? [...good.steps, step] : good.steps });
const step = (n: number, text: string) => change({ steps: good.steps.map((s, i) => (i === n ? text : s)) });
const found = (recipe: Recipe, rule: RecipeRuleName) =>
  checkRecipe(recipe, ctx, { only: [rule] }).map((f) => f.params);

const broken: Record<RecipeRuleName, Recipe[]> = {
  ids: [also({ ingredientId: 'moon', grams: 1 }, 'Add {moon}.')],
  items: [
    change({ items: [] }),
    item('root', { grams: 0 }),
    item('root', { grams: Number.NaN }),
    also(good.items[0]!),
  ],
  title: [change({ title: { en: '', de: ' ' } })],
  slots: [change({ slots: [] })],
  stepRefs: [step(0, 'Cut {leek}.'), step(0, 'Cut {root} and {root:0.5}.'), step(0, 'Cut {root:half}.')],
  typedAmount: [
    step(0, 'Add 200 g of water.'),
    step(0, 'Add ½ tsp of spice.'),
    step(0, 'Add 2l water.'),
    step(0, 'Add two hundred grams of it.'),
    step(0, 'Add two tablespoons of water.'),
    step(0, 'Wash 3 roots.'),
    step(0, 'Wash three small leaves of moss and two mosses.'),
  ],
  unusedItem: [step(2, 'Add water and simmer until soft.')],
  stepShape: [change({ steps: good.steps.slice(0, 3) }), step(0, `{root} ${'x'.repeat(300)}`)],
  groups: [item('grain', { group: 'rice' }), item('leaf', { group: 'side' })],
  pieces: [also({ ingredientId: 'pebble', grams: 60 })],
  rawHeated: [step(1, 'Fry {leaf} in {oil}.')],
  rawMissing: [change({ steps: ['Slice {root}.', 'Boil the eggs.'] })],
  plateStep: [
    step(3, 'Strew {leaf} over everything.'),
    step(3, 'Put {leaf} in a bowl and stir in the juices.'),
    also({ ingredientId: 'oil', grams: 0 }, 'Stir the leaf into the pot.'),
    step(2, 'Simmer {grain} with {salt}. Spoon the leaf over it.'),
    step(2, 'Simmer {grain} with {salt} and fold in the leaf.'),
  ],
  plateCore: [item('leaf', { grams: 5000 }), change({ items: [{ ...good.items[3]! }] })],
  plateNamed: [
    change({ title: { en: 'Leaf pot', de: 'Topf' } }),
    change({ title: { en: 'Pot', de: 'Blatt-Topf' } }),
  ],
  plateTwice: [also({ ingredientId: 'leaf', grams: 5, plate: true })],
  fatMissing: [change({ items: good.items.filter((i) => i.ingredientId !== 'oil') })],
  fatHigh: [item('oil', { grams: 28 })],
  fatTooHigh: [item('oil', { grams: 33 })],
  dryBeans: [also({ ingredientId: 'pulse', grams: 100 }, 'Boil {pulse} hard.')],
  riceDays: [change({ leftovers: { days: 2, freezable: true } })],
  doneness: [
    also({ ingredientId: 'shank', grams: 200 }, 'Fry {shank}.'),
    also({ ingredientId: 'shank', grams: 200 }, 'Fry {shank}; do not wait until no pink is left.'),
    also({ ingredientId: 'shank', grams: 200 }, 'Fry {shank}. No need to wait until the juices run clear.'),
  ],
  eggSet: [
    also({ ingredientId: 'yolk', grams: 100 }, 'Boil {yolk} for 5 minutes.'),
    also({ ingredientId: 'yolk', grams: 100 }, 'Fry {yolk} and leave the middle runny.'),
    also({ ingredientId: 'yolk', grams: 100 }, 'Fry {yolk}. No need to wait until whites and yolks are set.'),
    also({ ingredientId: 'yolk', grams: 100 }, 'Boil {yolk} for six minutes.'),
    also({ ingredientId: 'yolk', grams: 100 }, 'Fry {yolk} with the yolks still liquid.'),
  ],
  proseFood: [step(0, 'Wash the moss.')],
  cookEarly: [also({ ingredientId: 'shank', grams: 200 })],
  plateWeight: [item('root', { grams: 9000 })],
  extraField: [
    { ...good, energy: 1 } as Recipe,
    item('root', { energy: 1 }),
    change({ minutes: { ...good.minutes, rest: 1 } as Recipe['minutes'] }),
  ],
  band: [item('oil', { grams: 40 })],
  table: [
    change({ minutes: { active: 10, total: 35 } }),
    item('root', { grams: 401 }),
    change({ title: { ...good.title, en: 'Other' } }),
    item('leaf', { raw: undefined }),
    change({ slots: ['dinner'] }),
    also({ ingredientId: 'bread', grams: 1, plate: true }, 'Serve {bread} beside it.'),
    change({ id: 'unknown' }),
  ],
};

describe('rules', () => {
  it('number 29', () => expect(Object.keys(RULES)).toHaveLength(29));

  it('report nothing on a good recipe', () => expect(checkRecipe(good, ctx)).toEqual([]));

  it.each(Object.keys(RULES) as RecipeRuleName[])('%s can fail', (rule) => {
    for (const recipe of broken[rule]) expect(found(recipe, rule), JSON.stringify(recipe)).not.toEqual([]);
  });

  it('name the food and the step', () => {
    expect(found(step(1, 'Fry {leaf} in {oil}.'), 'rawHeated')).toEqual([{ ingredientId: 'leaf', step: 2 }]);
    expect(checkRecipe(item('oil', { grams: 28 }), ctx, { only: ['fatHigh'] })).toEqual([
      { recipeId: 'sample', rule: 'fatHigh', level: 'warning', params: { grams: 14 } },
    ]);
  });

  it('allow set eggs, long boiling, cups of water and a sign that stands', () => {
    const eggs = (text: string) => found(also({ ingredientId: 'yolk', grams: 100 }, text), 'eggSet');
    expect(eggs('Boil {yolk} for 10 minutes.')).toEqual([]);
    expect(eggs('Fry {yolk} until no longer runny, never soft-boiled.')).toEqual([]);
    expect(found(step(0, 'Add one cup of water and fill two bowls.'), 'typedAmount')).toEqual([]);
    const cut = also(
      { ingredientId: 'shank', grams: 200 },
      'Do not rush. Fry {shank} until no pink is left.',
    );
    expect(found(cut, 'doneness')).toEqual([]);
    const stir = also({ ingredientId: 'shank', grams: 200 }, 'Do not stop until no pink is left in {shank}.');
    expect(found(stir, 'doneness')).toEqual([]);
    expect(eggs('Boil {yolk} for twelve minutes until set.')).toEqual([]);
    expect(found(step(0, 'Mash until it turns to moss.'), 'proseFood')).toEqual([]);
    expect(found(step(0, 'Cut two root halves.'), 'typedAmount')).toEqual([]);
  });

  it('change levels and run only what is asked', () => {
    const fat = item('oil', { grams: 40 });
    expect(checkRecipe(fat, ctx).map((f) => f.rule)).toEqual(['fatTooHigh', 'band', 'table']);
    expect(
      checkRecipe(fat, ctx, { only: ['fatTooHigh'], levels: { fatTooHigh: 'warning' } }).map((f) => f.level),
    ).toEqual(['warning']);
  });

  it('work without a table', () => {
    const without = { ingredients, words: WORDS_EN, classes };
    expect(checkRecipe(item('oil', { grams: 30 }), without).map((f) => f.rule)).toEqual(['fatHigh']);
  });

  it('do not fail on an unknown food', () => {
    expect(() => checkRecipe(broken.ids[0]!, ctx)).not.toThrow();
  });

  it('judge a plate food by the last word of its name', () => {
    const seeds = food('seed', 'Leaf seed', 'Blattsaat', 500);
    const known = { ...ctx, ingredients: new Map([...ingredients, ['seed', seeds]]) };
    const recipe = also({ ingredientId: 'seed', grams: 5, plate: true }, 'Serve {seed} in a bowl.');
    const named = (en: string) =>
      checkRecipe({ ...recipe, title: { en, de: 'Topf' } }, known, { only: ['plateNamed'] });
    expect(named('Leaf stew').map((f) => f.params)).toEqual([{ ingredientId: 'leaf' }]);
    expect(named('Seed stew').map((f) => f.params)).toEqual([{ ingredientId: 'seed' }]);
  });

  it('accept the plural of a food only as a whole word', () => {
    expect(found(change({ title: { en: 'Leaflet pot', de: 'Blattgold' } }), 'plateNamed')).toEqual([]);
    expect(found(change({ title: { en: 'Leafs', de: 'Topf' } }), 'plateNamed')).not.toEqual([]);
  });
});

describe('classes', () => {
  it('hold the real foods that can be eaten raw', () => {
    for (const id of ['carrot', 'yoghurt-3-5', 'walnuts', 'rolled-oats', 'lemon'])
      expect(CLASSES.canBeRaw.has(id), id).toBe(true);
    for (const id of ['egg', 'spaetzle-fresh', 'mixed-rye-bread', 'beef-mince', 'berries-frozen', 'gherkins'])
      expect(CLASSES.canBeRaw.has(id), id).toBe(false);
    expect(CLASSES.seasoning.has('dried-lime')).toBe(true);
  });
});
