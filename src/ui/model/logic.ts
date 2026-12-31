// The one place screens import planning logic from. Stand-ins with the signatures of
// src/logic (WP4) until it is merged; then this file becomes re-exports, checked by
// logic.contract.ts and logic.parity.test.ts. Amounts, fit, plates, packs and shop
// days behave as WP4 does. `allocate`, the portioner, `validateWeek` and `eatOut` are
// much simpler: no screen may rely on how they choose.
import { addDays, diffDays, weekday, weekStartOf } from '../../domain/dates.ts';
import type {
  Batch,
  DateStr,
  GuestMeal,
  Id,
  Ingredient,
  Keep,
  Label,
  ListItem,
  Meal,
  Need,
  Person,
  Problem,
  Recipe,
  Settings,
  Slot,
  StockItem,
  WeekInput,
  WeekPlan,
} from '../../domain/types.ts';

export { addDays, diffDays, weekday, weekStartOf } from '../../domain/dates.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;
type Row = Recipe['items'][number];
export interface Nutrients {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fibre: number;
}
export interface BatchItem {
  ingredientId: Id;
  grams: number;
  pieces?: number;
  group?: string;
  raw?: true;
  plate?: true;
  /** The recipe's food that the pot's `swaps` replaced. */
  insteadOf?: Id;
}
export interface CookItem {
  ingredientId: Id;
  grams: number;
  pieces?: number;
  group?: string;
  raw?: true;
  plate?: { mealKey: string; grams: number }[];
  insteadOf?: Id;
}

/** The order of a day. */
export const SLOTS: readonly Slot[] = ['breakfast', 'lunch', 'snack', 'dinner'];
const LABELS: readonly Label[] = ['pork', 'alcohol', 'meat', 'fish', 'nuts', 'gluten', 'lactose', 'egg'];

export const mealKey = (meal: { personId: Id; date: DateStr; slot: Slot }): string =>
  `${meal.personId}|${meal.date}|${meal.slot}`;
export const guestKey = (meal: { date: DateStr; slot: Slot }): string => `guests|${meal.date}|${meal.slot}`;
export const dishId = (recipe: Pick<Recipe, 'id' | 'rootId'>): Id => recipe.rootId ?? recipe.id;

function must<T>(found: T | undefined, what: string): T {
  if (found === undefined) throw new RangeError(what);
  return found;
}
const food = (ingredients: Ingredients, id: Id) => must(ingredients.get(id), `Unknown ingredient: ${id}`);
const dish = (recipes: Recipes, id: Id) => must(recipes.get(id), `Unknown recipe: ${id}`);
const batchOf = (plan: WeekPlan, id: Id | undefined) =>
  must(
    plan.batches.find((b) => b.id === id),
    `Unknown batch: ${id}`,
  );

export function batchItems(recipe: Recipe, scale: number, ingredients: Ingredients): BatchItem[] {
  return recipe.items.map((row) => {
    const ingredient = food(ingredients, row.ingredientId);
    const item: BatchItem = { ingredientId: row.ingredientId, grams: row.grams * scale };
    const { pieceStep, gramsPerPiece, edibleShare } = ingredient;
    if (pieceStep && gramsPerPiece) {
      const perPiece = gramsPerPiece * edibleShare;
      item.pieces = Math.max(pieceStep, Math.floor(item.grams / perPiece / pieceStep + 0.5) * pieceStep);
      item.grams = item.pieces * perPiece;
    }
    if (row.group !== undefined) item.group = row.group;
    if (row.raw) item.raw = true;
    if (row.plate) item.plate = true;
    return item;
  });
}

/** The recipe with the pot's `swaps` applied, as the pot is cooked. */
const swapped = (recipe: Recipe, swaps: Batch['swaps']): Recipe =>
  swaps
    ? {
        ...recipe,
        items: recipe.items.map((r) => ({ ...r, ingredientId: swaps[r.ingredientId] ?? r.ingredientId })),
      }
    : recipe;

function sum(
  items: readonly { ingredientId: Id; grams: number }[],
  ingredients: Ingredients,
  factor = 1,
): Nutrients {
  const total: Nutrients = { kcal: 0, protein: 0, fat: 0, carbs: 0, fibre: 0 };
  for (const item of items) {
    const { per100g } = food(ingredients, item.ingredientId);
    for (const key of Object.keys(total) as (keyof Nutrients)[]) {
      total[key] += (per100g[key] * item.grams * factor) / 100;
    }
  }
  return total;
}

export const nutrition = (recipe: Recipe, scale: number, ingredients: Ingredients): Nutrients =>
  sum(batchItems(recipe, scale, ingredients), ingredients);

/** Going without leaves out the plate rows; all rows if the recipe no longer marks any. */
function leftOut(
  items: readonly Pick<Row, 'ingredientId' | 'plate'>[],
  row: Pick<Row, 'ingredientId' | 'plate'>,
  without: readonly Id[] | undefined,
): boolean {
  if (!without?.includes(row.ingredientId)) return false;
  return !!row.plate || !items.some((o) => o.plate && o.ingredientId === row.ingredientId);
}

export function mealNutrition(
  plan: WeekPlan,
  key: string,
  recipes: Recipes,
  ingredients: Ingredients,
  people: readonly Person[],
): Nutrients {
  const meal = must(
    plan.meals.find((m) => mealKey(m) === key),
    `Unknown meal: ${key}`,
  );
  const none: Nutrients = { kcal: 0, protein: 0, fat: 0, carbs: 0, fibre: 0 };
  if (meal.kind === 'skipped') return none;
  if (meal.kind === 'eatenOut') {
    const given = meal.kcalAssumed;
    if (given !== undefined && given >= 0 && given < Infinity) return { ...none, kcal: given };
    const person = must(
      people.find((p) => p.id === meal.personId),
      `Unknown person: ${meal.personId}`,
    );
    const all = SLOTS.reduce((a, slot) => a + person.slotShares[slot], 0);
    const planned = person.dailyKcal - person.bufferKcal;
    return { ...none, kcal: all > 0 ? (planned * person.slotShares[meal.slot]) / all : 0 };
  }
  const batch = batchOf(plan, meal.batchId);
  const items = batchItems(swapped(dish(recipes, batch.recipeId), batch.swaps), batch.scale, ingredients);
  return sum(
    items.filter((item) => !leftOut(items, item, meal.without)),
    ingredients,
    meal.share ?? 0,
  );
}

const guestShare = (guest: Pick<GuestMeal, 'servings'>, scale: number) => guest.servings / (2 * scale);

export function itemsForBatch(
  plan: WeekPlan,
  batchId: Id,
  recipes: Recipes,
  ingredients: Ingredients,
): CookItem[] {
  const batch: Batch = batchOf(plan, batchId);
  const meals = plan.meals.filter((m) => m.kind === 'batch' && m.batchId === batchId);
  const guests = plan.guests.filter((g) => g.batchId === batchId);
  const recipe = dish(recipes, batch.recipeId);
  const rows = batchItems(swapped(recipe, batch.swaps), batch.scale, ingredients);
  rows.forEach((row, n) => {
    const own = recipe.items[n]!.ingredientId;
    if (own !== row.ingredientId) row.insteadOf = own;
  });
  return rows.flatMap((row) => {
    const { plate, ...item }: BatchItem = row;
    const out: CookItem = { ...item };
    const leavers = meals.filter((m) => leftOut(rows, row, m.without));
    const takers = meals.filter((m) => !leavers.includes(m));
    if (leavers.length > 0) {
      if (takers.length === 0 && guests.length === 0) return [];
      out.grams = row.grams * Math.max(0, 1 - leavers.reduce((a, m) => a + (m.share ?? 0), 0));
      if (out.grams <= 1e-9) return [];
      if (row.pieces !== undefined) {
        const step = food(ingredients, row.ingredientId).pieceStep!;
        const perPiece = row.grams / row.pieces;
        out.pieces = Math.ceil(out.grams / perPiece / step - 1e-6) * step;
        out.grams = out.pieces * perPiece;
      }
    }
    if (plate) {
      out.plate = [
        ...takers.map((m) => ({ mealKey: mealKey(m), grams: row.grams * (m.share ?? 0) })),
        ...guests.map((g) => ({ mealKey: guestKey(g), grams: row.grams * guestShare(g, batch.scale) })),
      ];
    }
    return [out];
  });
}

export function recipeLabels(recipe: Recipe, ingredients: Ingredients): Label[] {
  const found = new Set(recipe.items.flatMap((row) => food(ingredients, row.ingredientId).labels));
  return LABELS.filter((label) => found.has(label));
}

export interface Fit {
  fits: boolean;
  without: Id[];
  because: { ingredientId?: Id; label?: Label }[];
  /** Little lactose that the person has not ticked: "Check the pack". */
  checkPack?: Id[];
}

export function fitFor(
  recipe: Recipe,
  person: Pick<Person, 'excludedLabels' | 'excludedRecipes' | 'avoids' | 'lactoseFree'>,
  ingredients: Ingredients,
): Fit {
  const excluded =
    person.excludedRecipes.includes(dishId(recipe)) || person.excludedRecipes.includes(recipe.id);
  const labels = recipeLabels(recipe, ingredients).filter((l) => person.excludedLabels.includes(l));
  const without = new Set<Id>();
  const cookedIn = new Set<Id>();
  let kcal = 0;
  let kcalWithout = 0;
  for (const item of batchItems(recipe, 1, ingredients)) {
    const ingredient = food(ingredients, item.ingredientId);
    const itemKcal = (ingredient.per100g.kcal * item.grams) / 100;
    kcal += itemKcal;
    const avoided = person.avoids.some(
      ({ what, when }) =>
        ('family' in what ? what.family === ingredient.family : what.ingredientId === item.ingredientId) &&
        (when === 'always' || (when === 'raw') === !!item.raw),
    );
    if (!avoided) continue;
    if (item.plate) {
      without.add(item.ingredientId);
      kcalWithout += itemKcal;
    } else cookedIn.add(item.ingredientId);
  }
  // More than half of the calories left out: the dish does not fit.
  const tooMuch = kcalWithout > 0.5 * kcal;
  if (!excluded && !labels.length && !cookedIn.size && !tooMuch) {
    const checkPack = recipe.items
      .map((row) => row.ingredientId)
      .filter((id) => {
        const group = food(ingredients, id).lactose;
        return group !== undefined && group !== 'free' && !person.lactoseFree?.fine.includes(group);
      });
    const fit: Fit = { fits: true, without: [...without], because: [] };
    return person.lactoseFree && checkPack.length ? { ...fit, checkPack } : fit;
  }
  const foods = tooMuch ? new Set([...cookedIn, ...without]) : cookedIn;
  return {
    fits: false,
    without: [],
    because: [...labels.map((label) => ({ label })), ...[...foods].map((ingredientId) => ({ ingredientId }))],
  };
}

export const allowedFor = (
  recipe: Recipe,
  person: Pick<Person, 'excludedLabels' | 'excludedRecipes' | 'avoids'>,
  ingredients: Ingredients,
): boolean => fitFor(recipe, person, ingredients).fits;

/** Grams per plate of one weighed group. Shares are parts of the whole and are not normalised. */
export function plateGrams(
  netGrams: number,
  shares: { mealKey: string; share: number }[],
): Record<string, number> {
  if (!(netGrams > 0) || !Number.isFinite(netGrams)) throw new RangeError(`Not a net weight: ${netGrams}`);
  let total = 0;
  const plates: Record<string, number> = {};
  for (const { mealKey: key, share } of shares) {
    if (!(share >= 0)) throw new RangeError(`Not a share: ${share}`);
    total += share;
    plates[key] = (plates[key] ?? 0) + netGrams * share;
  }
  if (total > 1 + 1e-9) throw new RangeError(`The shares add up to ${total}`);
  return plates;
}

// ---------------------------------------------------------------- shop days

/** Easter Sunday, Gregorian (Meeus, Jones, Butcher). */
function easter(year: number): DateStr {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  const two = (v: number) => String(v).padStart(2, '0');
  return `${year}-${two(Math.floor(n / 31))}-${two((n % 31) + 1)}`;
}

const REGIONAL: Record<string, string> = {
  '01-06': 'BW BY ST',
  '03-08': 'BE MV',
  '08-15': 'BY SL',
  '09-20': 'TH',
  '10-31': 'BB HB HH MV NI SN ST SH TH',
  '11-01': 'BW BY NW RP SL',
};

const REGIONS = 'BW BY BE BB HB HH HE MV NI NW RP SL SN ST SH TH'.split(' ');

/** Not a Sunday and no public holiday of `region`. */
export function shopOpen(date: DateStr, region: string | null): boolean {
  if (region !== null && !REGIONS.includes(region)) throw new RangeError('unknown holiday region');
  const day = date.slice(5);
  if (weekday(date) === 7 || ['01-01', '05-01', '10-03', '12-25', '12-26'].includes(day)) return false;
  const after = diffDays(easter(Number(date.slice(0, 4))), date);
  if ([-2, 1, 39, 50].includes(after)) return false;
  if (region === null) return true;
  if (REGIONAL[day]?.split(' ').includes(region)) return false;
  if (after === 60 && ['BW', 'BY', 'HE', 'NW', 'RP', 'SL'].includes(region)) return false;
  return !(region === 'SN' && weekday(date) === 3 && day >= '11-16' && day <= '11-22');
}

export function shoppingDayFor(
  weekStart: DateStr,
  shoppingWeekday: Settings['shoppingWeekday'],
  region: string | null,
): DateStr {
  let date = addDays(weekStartOf(weekStart, shoppingWeekday), -1);
  while (!shopOpen(date, region)) date = addDays(date, -1);
  return date;
}

// ---------------------------------------------------------------- stock and list

export interface AllocateOptions {
  /** Other plans with uncooked batches; all are served in date order. */
  open?: WeekPlan[];
  /** Only this batch, as if cooked today. */
  batchId?: Id;
  freezerGrams?: number;
}
export interface StockUse {
  stockId: Id;
  ingredientId: Id;
  batchId: Id;
  date: DateStr;
  grams: number;
  freeze?: true;
}
export interface Allocation {
  uses: StockUse[];
  free: StockItem[];
  needs: Need[];
  later: Need[];
}

/**
 * Simple: the earliest end first, one pass, weights as bought. It gives every field of the
 * real one (`later`, `takenOverGrams`, `refill`, `freeze`), by much rougher rules.
 */
export function allocate(
  plan: WeekPlan,
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  opts: AllocateOptions = {},
): Allocation {
  const left = stock
    .map((s) => ({ ...s }))
    .sort((a, b) => (a.useBy ?? '9999').localeCompare(b.useBy ?? '9999'));
  const uses: StockUse[] = [];
  const needs = new Map<Id, Need>();
  const later: Need[] = [];
  /** Own uses, for the refill of speciality items. */
  const used = new Map<Id, { grams: number; firstUse: DateStr }>();
  const trip = plan.shoppingDay > today ? plan.shoppingDay : today;
  let freezer = opts.freezerGrams ?? Infinity;
  const batches = [...(opts.open ?? []), plan]
    .flatMap((p) =>
      p.batches
        .filter((b) => (!b.cooked && b.cookDate >= today) || (p === plan && b.id === opts.batchId))
        .map((b) => ({ p, b, date: b.id === opts.batchId ? today : b.cookDate })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const { p, b, date } of batches) {
    const own = p === plan && (opts.batchId === undefined || b.id === opts.batchId);
    for (const item of itemsForBatch(p, b.id, recipes, ingredients)) {
      const ingredient = food(ingredients, item.ingredientId);
      let rest = item.grams / ingredient.edibleShare;
      if (own) {
        const sum = used.get(ingredient.id) ?? { grams: 0, firstUse: date };
        used.set(ingredient.id, { ...sum, grams: sum.grams + rest });
      }
      const keepsFrozen = ingredient.keepsDays.frozen ?? -1;
      for (const s of left) {
        if (s.ingredientId !== ingredient.id) continue;
        const freeze = s.useBy !== null && s.useBy < date;
        // Frozen before it expires; not while cooking, and never what is eaten raw.
        const cannot =
          freeze &&
          (item.raw ||
            opts.batchId !== undefined ||
            s.place === 'freezer' ||
            s.thawed ||
            s.useBy! < today ||
            keepsFrozen < diffDays(today, date));
        if (cannot) continue;
        const grams = Math.min(rest, s.grams, freeze ? freezer : Infinity);
        if (grams <= 0) continue;
        s.grams -= grams;
        rest -= grams;
        if (freeze) freezer -= grams;
        if (own)
          uses.push({
            stockId: s.id,
            ingredientId: s.ingredientId,
            batchId: b.id,
            date,
            grams,
            ...(freeze && { freeze: true as const }),
          });
      }
      // What an older plan cooks on or after this trip's day is bought on this trip.
      const takenOver = p !== plan && p.shoppingDay < plan.shoppingDay && date >= trip;
      if (rest <= 1e-6 || !(own || (takenOver && opts.batchId === undefined))) continue;
      const days = diffDays(trip, date);
      const tooEarly =
        opts.batchId === undefined &&
        !ingredient.rawAnimal &&
        days > ingredient.keepsDays.closed &&
        (item.raw || keepsFrozen < days);
      if (tooEarly) {
        later.push({ ingredientId: ingredient.id, grams: rest, firstUse: date });
        continue;
      }
      const need = needs.get(ingredient.id) ?? {
        ingredientId: ingredient.id,
        grams: 0,
        firstUse: date,
        usedGrams: 0,
      };
      need.grams += rest;
      need.usedGrams! += rest;
      if (takenOver) need.takenOverGrams = (need.takenOverGrams ?? 0) + rest;
      needs.set(ingredient.id, need);
    }
  }
  const free = left.filter((s) => s.grams > 1e-6);
  if (opts.batchId === undefined) {
    // A speciality item: as much stays at home as this week uses.
    for (const [ingredientId, { grams, firstUse }] of used) {
      if (needs.has(ingredientId) || !food(ingredients, ingredientId).stockUp) continue;
      const atHome = free.filter((s) => s.ingredientId === ingredientId).reduce((a, s) => a + s.grams, 0);
      if (atHome < grams - 1e-6)
        needs.set(ingredientId, { ingredientId, grams: grams - atHome, firstUse, refill: true });
    }
  }
  return { uses, free, needs: [...needs.values()], later };
}

export const needs = (
  plan: WeekPlan,
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  opts?: AllocateOptions,
): Need[] => allocate(plan, stock, recipes, ingredients, today, opts).needs;

export type PacksFor = (ingredientId: Id) => readonly { grams: number }[] | null;
type Packs = ListItem['packs'];
const isLoose = (i: Ingredient) => i.packs.length === 0 || i.packs[0]!.label === 'lose';

/** Least weight that covers, then fewest packs; largest first. */
function choosePacks(grams: number, sizes: readonly { grams: number }[]): Packs {
  const sorted = [...new Set(sizes.map((s) => s.grams))].filter((s) => s > 0).sort((a, b) => b - a);
  if (sorted.length === 0) return [{ grams: Math.ceil(grams - 1e-6), count: 1 }];
  let best: { total: number; packs: number; counts: number[] } | undefined;
  const counts: number[] = [];
  const search = (at: number, rest: number, total: number, packs: number) => {
    const size = sorted[at]!;
    const most = Math.max(0, Math.ceil((rest - 1e-6) / size));
    const last = at === sorted.length - 1;
    for (let count = most; count >= (last ? most : 0); count--) {
      counts[at] = count;
      const now = total + count * size;
      if (!last && rest - count * size > 1e-6) {
        search(at + 1, rest - count * size, now, packs + count);
        continue;
      }
      const better =
        !best || now < best.total - 1e-6 || (now < best.total + 1e-6 && packs + count < best.packs);
      if (better) best = { total: now, packs: packs + count, counts: counts.slice(0, at + 1) };
    }
  };
  search(0, grams, 0, 0);
  return best!.counts.map((count, at) => ({ grams: sorted[at]!, count })).filter((pack) => pack.count > 0);
}

/** Ids are `week:<ingredient>` or `stockUp:<ingredient>`; `text` stays empty. No leftovers here. */
export function toPacks(
  list: Need[],
  packsFor: PacksFor,
  { ingredients }: { ingredients: Ingredients; shoppingDay: DateStr },
): { items: ListItem[]; leftovers: StockItem[] } {
  const items = list
    .filter((need) => need.grams > 1e-6)
    .map((need): ListItem => {
      const ingredient = food(ingredients, need.ingredientId);
      const special = packsFor(need.ingredientId);
      const on = need.refill ? 'stockUp' : 'week';
      return {
        id: `${on}:${need.ingredientId}`,
        ingredientId: need.ingredientId,
        text: '',
        packs: choosePacks(need.grams, special?.length ? special : ingredient.packs),
        chain: null,
        list: on,
        checked: false,
        checkedPacks: null,
        finished: null,
        part: 1,
        neededGrams: need.grams,
        source: 'plan',
        weekPlanId: null,
      };
    });
  return { items, leftovers: [] };
}

export function stockAfterShopping(
  items: ListItem[],
  stock: StockItem[],
  ingredients: Ingredients,
  today: DateStr,
): StockItem[] {
  const result = stock.map((s) => ({ ...s }));
  for (const row of items) {
    if (row.ingredientId === null) continue;
    const ingredient = food(ingredients, row.ingredientId);
    const sizes = (row.checkedPacks ?? row.packs).flatMap(({ grams, count }) =>
      isLoose(ingredient) ? [grams * count] : Array.from({ length: count }, () => grams),
    );
    const packs = isLoose(ingredient) ? [sizes.reduce((a, b) => a + b, 0)] : sizes;
    packs.forEach((grams, n) => {
      if (grams <= 1e-6) return;
      result.push({
        id: `${row.id}:${today}:${n}`,
        ingredientId: ingredient.id,
        grams,
        opened: false,
        useBy: addDays(today, ingredient.keepsDays.closed),
        place: ingredient.aisle === 'frozen' ? 'freezer' : 'fridge',
        level: 'exact',
      });
    });
  }
  return result;
}

export function stockAfterCooking(
  plan: WeekPlan,
  batchId: Id,
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  opts: { open: WeekPlan[] },
): StockItem[] {
  const used = new Map<Id, number>();
  for (const use of allocate(plan, stock, recipes, ingredients, today, { ...opts, batchId }).uses)
    used.set(use.stockId, (used.get(use.stockId) ?? 0) + use.grams);
  return stock
    .map((s) => ({
      ...s,
      grams: s.grams - (used.get(s.id) ?? 0),
      ...(used.has(s.id) && { opened: true }),
    }))
    .filter((s) => s.grams > 1e-6);
}

// ---------------------------------------------------------------- portions, checks, eating out

export interface PortionOptions {
  keep?: Keep;
  from?: DateStr;
}
export interface Portioned {
  plan: WeekPlan;
  problems: Problem[];
}
export interface Portioner {
  solve(plan: WeekPlan, opts?: PortionOptions): Portioned;
}

/** Changes no amounts; it only fills `without` for meals that are not fixed. */
export function createPortioner(people: Person[], recipes: Recipes, ingredients: Ingredients): Portioner {
  return {
    solve(plan, opts) {
      const kept = new Set(opts?.keep?.meals.map(mealKey));
      const meals = plan.meals.map((meal) => {
        const person = people.find((p) => p.id === meal.personId);
        const batch = plan.batches.find((b) => b.id === meal.batchId);
        const fixed = kept.has(mealKey(meal)) || (opts?.from !== undefined && meal.date < opts.from);
        if (!person || !batch || fixed) return meal;
        const { without } = fitFor(dish(recipes, batch.recipeId), person, ingredients);
        const next: Meal = { ...meal, without };
        if (!without.length) delete next.without;
        return next;
      });
      return { plan: { ...plan, meals }, problems: [] };
    },
  };
}

export const setPortions = (
  plan: WeekPlan,
  people: Person[],
  recipes: Recipes,
  ingredients: Ingredients,
  opts: PortionOptions = {},
): Portioned => createPortioner(people, recipes, ingredients).solve(plan, opts);

export interface ValidateOptions {
  tripDay?: DateStr | null;
  stock?: StockItem[];
  open?: readonly WeekPlan[];
  today?: DateStr;
  freezerGrams?: number;
  keep?: Keep;
  from?: DateStr;
  timeLimits?: WeekInput['timeLimits'];
  cookDays?: number;
}

/** Only meals whose batch or dish is gone. */
export function validateWeek(
  plan: WeekPlan,
  people: Person[],
  recipes: Recipes,
  ingredients: Ingredients,
  opts: ValidateOptions = {},
): Problem[] {
  void [people, ingredients, opts];
  return plan.meals
    .filter((m) => m.kind === 'batch')
    .filter((m) => !recipes.has(plan.batches.find((b) => b.id === m.batchId)?.recipeId ?? ''))
    .map((m) => ({
      code: 'missingMeal',
      severity: 'error' as const,
      personId: m.personId,
      date: m.date,
      slot: m.slot,
    }));
}

export type EatOutContext = WeekInput & { bought: boolean };
export interface EatOutOption {
  plan: WeekPlan;
  move: 'later' | 'freeze' | 'drop' | 'smaller';
  problems: Problem[];
  freeze?: { stockId: Id; grams: number }[];
}

/** One option per `move`, `drop` with a problem. */
export function eatOut(
  plan: WeekPlan,
  who: Id[],
  date: DateStr,
  slots: Slot[],
  as: 'eatenOut' | 'skipped',
  kcalAssumed: Record<string, number>,
  ctx: EatOutContext,
): { options: EatOutOption[] } {
  const hit = (m: Meal) => m.date === date && slots.includes(m.slot) && who.includes(m.personId);
  const moved = new Set(plan.meals.filter(hit).map((m) => m.batchId));
  const meals = plan.meals.map((m): Meal => {
    if (!hit(m)) return m;
    const out: Meal = { personId: m.personId, date: m.date, slot: m.slot, kind: as };
    const kcal = kcalAssumed[mealKey(m)];
    return as === 'eatenOut' && kcal !== undefined ? { ...out, kcalAssumed: kcal } : out;
  });
  const used = new Set(meals.map((m) => m.batchId));
  const base: WeekPlan = {
    ...plan,
    meals,
    batches: plan.batches.filter((b) => used.has(b.id) || b.cooked),
    guests: plan.guests.filter((g) => used.has(g.batchId)),
  };
  const later: WeekPlan = {
    ...base,
    batches: base.batches.map((b) => (moved.has(b.id) ? { ...b, cookDate: addDays(b.cookDate, 1) } : b)),
  };
  return {
    options: [
      { plan: base, move: 'smaller', problems: [] },
      { plan: later, move: 'later', problems: [] },
      ...(ctx.bought && ctx.freezerGrams > 0 ? [{ plan: base, move: 'freeze' as const, problems: [] }] : []),
      { plan: base, move: 'drop', problems: [{ code: 'dayUnder', severity: 'warning', date }] },
    ],
  };
}
