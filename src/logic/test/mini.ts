// privacy: sample-data
// A few invented foods with round numbers, so that expected values can be worked out by hand.
import { addDays } from '../../domain/dates.ts';
import type {
  Batch,
  DateStr,
  GuestMeal,
  Id,
  Ingredient,
  Meal,
  Person,
  Recipe,
  Slot,
  StockItem,
  WeekPlan,
} from '../../domain/types.ts';

/** kcal, protein, fat, carbs, fibre per 100 g of edible food. */
type Values = [kcal: number, protein: number, fat?: number, carbs?: number, fibre?: number];
/** Days closed, opened, frozen. */
type Keeps = [closed: number, opened: number, frozen?: number];

export function food(
  id: Id,
  aisle: Ingredient['aisle'],
  [kcal, protein, fat = 0, carbs = 0, fibre = 0]: Values,
  [closed, opened, frozen]: Keeps,
  packs: number[],
  more: Partial<Ingredient> = {},
): Ingredient {
  return {
    id,
    name: { de: id, en: id },
    source: { kind: 'other', ref: 'invented' },
    per100g: { kcal, protein, fat, carbs, fibre, alcohol: 0 },
    edibleShare: 1,
    packs: packs.map((grams) => ({ grams, label: `${grams} g` })),
    keepsDays: { closed, opened, ...(frozen !== undefined && { frozen }) },
    aisle,
    stockUp: false,
    labels: [],
    ...more,
  };
}

const loose = (grams: number): Partial<Ingredient> => ({
  gramsPerPiece: grams,
  packs: [{ grams, label: 'lose' }],
});

export const FOODS: ReadonlyMap<Id, Ingredient> = new Map(
  [
    food('rice', 'grains', [350, 7, 1, 78, 1.4], [700, 300], [500, 1000], { cookedFactor: 3 }),
    food('oil', 'oils', [900, 0, 100], [300, 180], [900]),
    food('mince', 'meat', [200, 20, 13], [1, 1, 60], [400, 800], {
      cookedFactor: 0.8,
      rawAnimal: true,
      labels: ['meat'],
      family: 'beef',
    }),
    food('fish', 'fish', [100, 20, 2], [1, 1], [300], { rawAnimal: true, labels: ['fish'] }),
    food('ham', 'meat', [110, 20, 3], [14, 3, 60], [150], { labels: ['pork', 'meat'] }),
    food('carrot', 'produce', [40, 1, 0, 7, 3], [21, 14], [], { ...loose(100), edibleShare: 0.8 }),
    food('onion', 'produce', [30, 1, 0, 5, 1.5], [30, 7], [], { ...loose(100), family: 'onion' }),
    food('red-onion', 'produce', [30, 1, 0, 5, 1.5], [30, 7], [], { ...loose(100), family: 'onion' }),
    food('radish', 'produce', [15, 1, 0, 2, 1.5], [5, 3], [200]),
    food('chives', 'produce', [30, 4, 1, 2, 5], [5, 2, 180], [25]),
    food('berries', 'frozen', [50, 1, 0, 9, 4], [180, 90], [500]),
    food('peas', 'frozen', [80, 6, 0, 11, 5], [180, 90], [750]),
    food('milk', 'dairy', [50, 3, 2, 5], [8, 4], [1000], { labels: ['lactose'] }),
    food('yoghurt', 'dairy', [60, 4, 3, 4], [14, 4], [500], { labels: ['lactose'] }),
    food('spread', 'dairy', [250, 8, 24, 2], [14, 3], [200], { labels: ['lactose'] }),
    food('egg', 'dairy', [140, 12, 10, 1], [21, 21], [600], {
      gramsPerPiece: 60,
      edibleShare: 0.89,
      pieceStep: 1,
      labels: ['egg'],
    }),
    food('avocado', 'produce', [160, 2, 15, 2, 6], [5, 2], [], {
      ...loose(200),
      edibleShare: 0.75,
      pieceStep: 0.5,
    }),
    food('bread', 'bakery', [250, 8, 1, 50, 6], [5, 4, 60], [500], { labels: ['gluten'] }),
    food('oats', 'breakfast', [370, 13, 7, 59, 10], [300, 180], [500], { labels: ['gluten'] }),
    food('saffron', 'speciality', [300, 10, 6, 60], [700, 700], [1], { stockUp: true }),
  ].map((item) => [item.id, item]),
);

type Mark = 'r' | 'p' | 'rp';
/** `[id, grams]`, with `r` = raw, `p` = added on the plate, and the group of a separate pot. */
export type Row = [id: Id, grams: number, mark?: Mark | '', group?: string];

export function dish(id: Id, slots: Slot[], rows: Row[], more: Partial<Recipe> = {}): Recipe {
  return {
    id,
    title: { en: id, de: id },
    cuisine: 'other',
    slots,
    items: rows.map(([ingredientId, grams, mark = '', group]) => ({
      ingredientId,
      grams,
      ...(group !== undefined && { group }),
      ...(mark.includes('r') && { raw: true as const }),
      ...(mark.includes('p') && { plate: true as const }),
    })),
    steps: [],
    minutes: { active: 10, total: 20 },
    leftovers: { days: 0, freezable: false },
    cookEarly: false,
    ...more,
  };
}

export const recipeMap = (...recipes: Recipe[]): ReadonlyMap<Id, Recipe> =>
  new Map(recipes.map((recipe) => [recipe.id, recipe]));

export function person(id: Id, more: Partial<Person> = {}): Person {
  return {
    id,
    dailyKcal: 3000,
    proteinMinG: 90,
    bufferKcal: 0,
    slotShares: { breakfast: 0.25, lunch: 0.3, dinner: 0.35, snack: 0.1 },
    excludedLabels: [],
    excludedRecipes: [],
    avoids: [],
    usual: {},
    ...more,
  };
}

/** A Sunday; the shopping day is the Saturday before. */
export const WEEK = '2027-01-10';
export const day = (n: number): DateStr => addDays(WEEK, n);

export const batch = (
  id: Id,
  recipeId: Id,
  scale: number,
  onDay: number,
  more: Partial<Batch> = {},
): Batch => ({
  id,
  recipeId,
  scale,
  cookDate: day(onDay),
  ...more,
});
export const meal = (
  personId: Id,
  onDay: number,
  slot: Slot,
  batchId: Id,
  share?: number,
  without?: Id[],
): Meal => ({
  personId,
  date: day(onDay),
  slot,
  kind: 'batch',
  batchId,
  ...(share !== undefined && { share }),
  ...(without && { without }),
});
export const guests = (onDay: number, slot: Slot, batchId: Id, servings: number): GuestMeal => ({
  date: day(onDay),
  slot,
  batchId,
  servings,
});
export const week = (batches: Batch[], meals: Meal[], guestMeals: GuestMeal[] = []): WeekPlan => ({
  id: 'week',
  weekStart: WEEK,
  shoppingDay: day(-1),
  batches,
  meals,
  guests: guestMeals,
});

export const stockItem = (
  id: Id,
  ingredientId: Id,
  grams: number,
  useBy: number | null,
  more: Partial<StockItem> = {},
): StockItem => ({
  id,
  ingredientId,
  grams,
  opened: false,
  useBy: useBy === null ? null : day(useBy),
  place: 'fridge',
  level: 'exact',
  ...more,
});
