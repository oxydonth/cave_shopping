// How the list is shown: amounts as people buy them, and rows in walking order.
import { AISLES } from '../../data/ingredients/lists.ts';
import type { Aisle, DateStr, Id, Ingredient, ListItem, Recipe, Slot, WeekPlan } from '../../domain/types.ts';
import { isKnown, itemsForBatch, SLOTS } from './logic.ts';

type Ingredients = ReadonlyMap<Id, Ingredient>;
type Packs = ListItem['packs'];

// ---------------------------------------------------------------- amounts

/** What one piece of a food is called; all others are "pieces". */
const UNITS = {
  egg: 'egg',
  lemon: 'lemon',
  orange: 'orange',
  apple: 'apple',
  banana: 'banana',
  onion: 'onion',
  'red-onion': 'onion',
  garlic: 'bulb',
  carrot: 'carrot',
  tomato: 'tomato',
  'bell-pepper': 'pepper',
  pepper: 'pepper',
  'potato-waxy': 'potato',
  'potato-floury': 'potato',
  'wheat-roll': 'roll',
  bratwurst: 'sausage',
  'wiener-sausage': 'sausage',
} as const;
export type Unit = (typeof UNITS)[keyof typeof UNITS] | 'piece';

export const unitOf = (id: Id): Unit => (UNITS as Record<Id, Unit>)[id] ?? 'piece';

/** By the first word of the pack label, which is what is printed on the shelf. */
const CONTAINERS = {
  Dose: 'tin',
  Döschen: 'tin',
  Glas: 'jar',
  Netz: 'net',
  Beutel: 'bag',
  Becher: 'tub',
  Flasche: 'bottle',
  Schachtel: 'box',
  Bund: 'bunch',
  Topf: 'pot',
  Laib: 'loaf',
  Tube: 'tube',
  Packung: 'pack',
  Schale: 'pack',
} as const;
export type Container = (typeof CONTAINERS)[keyof typeof CONTAINERS];

export interface Size {
  grams: number;
  /** Sold by the piece: `grams` is one piece. */
  loose?: true;
  /** How many pieces a pack holds, if the label says so. */
  pieces?: number;
  container?: Container;
  /** Sold as a bunch in two sizes: only the weight tells them apart. */
  weighed?: true;
  drained?: true;
  /** For what is sold by volume. */
  ml?: number;
}

export type Part =
  /** Counted: "10 eggs". `boxes` holds the count of each box, if there are several. */
  | { kind: 'pieces'; unit: Unit; count: number; boxes: number[] }
  | { kind: 'packs'; count: number; size: Size }
  | { kind: 'weight'; grams: number };

/** The fake data gives its egg no weight per piece; every real egg has one. */
const PIECE_GRAMS: Record<Id, number> = { egg: 60 };
export const pieceGrams = (ingredient: Ingredient): number | undefined =>
  ingredient.gramsPerPiece ?? PIECE_GRAMS[ingredient.id];

export function sizeOf(ingredient: Ingredient, grams: number): Size {
  const label = ingredient.packs.find((p) => Math.abs(p.grams - grams) < 0.5)?.label ?? '';
  const piece = pieceGrams(ingredient);
  if (label === 'lose') return { grams, loose: true, ...(piece && { pieces: 1 }) };
  const size: Size = { grams };
  // Sold one by one, such as a head of broccoli.
  if (label === 'Stück' && piece)
    return { grams, loose: true, pieces: Math.max(1, Math.round(grams / piece)) };
  // Where a piece has no usual weight, as with meat and fish, the weight says more.
  const stated = piece ? /(\d+)\s+(?:Stück|Knollen|Scheiben|Aufbackbrötchen)/.exec(label) : null;
  if (stated) size.pieces = Number(stated[1]);
  // Eggs are counted even where the label does not say how many.
  else if (ingredient.id === 'egg' && piece) size.pieces = Math.max(1, Math.round(grams / piece));
  const container = (CONTAINERS as Record<string, Container>)[label.split(/[, ]/)[0]!];
  if (container) size.container = container;
  if (container === 'bunch' && ingredient.packs.filter((p) => p.label === label).length > 1)
    size.weighed = true;
  if (label.includes('abgetropft')) size.drained = true;
  const volume = /(\d+(?:,\d+)?)\s*(ml|l)\b/.exec(label);
  if (volume) size.ml = Number(volume[1]!.replace(',', '.')) * (volume[2] === 'l' ? 1000 : 1);
  return size;
}

export function amountOf(ingredient: Ingredient | undefined, packs: Packs): Part[] {
  if (!ingredient) return [];
  const parts: Part[] = [];
  let pieces = 0;
  const boxes: number[] = [];
  for (const { grams, count } of packs) {
    const size = sizeOf(ingredient, grams);
    if (size.pieces !== undefined) {
      pieces += size.pieces * count;
      if (!size.loose) boxes.push(...Array<number>(count).fill(size.pieces));
    } else if (ingredient.packs.length === 0 || size.loose) {
      parts.push({ kind: 'weight', grams: grams * count });
    } else parts.push({ kind: 'packs', count, size });
  }
  if (pieces > 0) {
    const counted: Part = { kind: 'pieces', unit: unitOf(ingredient.id), count: pieces, boxes: [] };
    if (boxes.length > 1) counted.boxes = boxes;
    parts.unshift(counted);
  }
  return parts;
}

/** The need in the same words: whole pieces, or a weight. */
export function neededOf(ingredient: Ingredient, grams: number): Part {
  const piece = pieceGrams(ingredient);
  // A piece that is 2% short is a rounded one, not one more to buy.
  return piece
    ? { kind: 'pieces', unit: unitOf(ingredient.id), count: Math.ceil(grams / piece - 0.02), boxes: [] }
    : { kind: 'weight', grams };
}

/** Every pack size a person can have taken, largest first. */
export function sizesOf(ingredient: Ingredient, packs: Packs): number[] {
  const all = [...ingredient.packs.map((p) => p.grams), ...packs.map((p) => p.grams)];
  return [...new Set(all)].sort((a, b) => b - a);
}

// ---------------------------------------------------------------- what it is for

export interface MealUse {
  batchId: Id;
  recipeId: Id;
  /** The days it is eaten, each once. */
  meals: { date: DateStr; slot: Slot }[];
}

/** The dishes of a plan still to be cooked that need this food, in the order of eating. */
export function mealsFor(
  plan: WeekPlan,
  ingredientId: Id,
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: Ingredients,
  today: DateStr,
): MealUse[] {
  const order = (m: { date: DateStr; slot: Slot }) => `${m.date}|${SLOTS.indexOf(m.slot)}`;
  return plan.batches
    .filter(
      (b) =>
        !b.cooked &&
        b.cookDate >= today &&
        isKnown({ recipes, ingredients }, b) &&
        itemsForBatch(plan, b.id, recipes, ingredients).some((i) => i.ingredientId === ingredientId),
    )
    .map(({ id: batchId, recipeId, cookDate }) => {
      const eaten = [...plan.meals, ...plan.guests].filter((m) => m.batchId === batchId);
      const days = new Map(eaten.map((m) => [order(m), { date: m.date, slot: m.slot }]));
      const meals = [...days.keys()].sort().map((key) => days.get(key)!);
      return {
        batchId,
        recipeId,
        meals: meals.length ? meals : [{ date: cookDate, slot: 'dinner' as const }],
      };
    })
    .sort((a, b) => order(a.meals[0]!).localeCompare(order(b.meals[0]!)));
}

// ---------------------------------------------------------------- order

export interface AisleGroup {
  /** `null`: typed by hand, no aisle. */
  aisle: Aisle | null;
  rows: ListItem[];
}
export interface Section {
  /** `null`: no plan at all. */
  weekStart: DateStr | null;
  /** Only while there are two shops to go to. */
  chain: string | null;
  aisles: AisleGroup[];
}

/** Rows without a known plan stand in the first week; rows without a shop in the first shop. */
export function sectionsOf(
  rows: ListItem[],
  plans: Pick<WeekPlan, 'id' | 'weekStart'>[],
  ingredients: Ingredients,
  aisleOrder: readonly Aisle[],
): Section[] {
  const order: Aisle[] = [...aisleOrder];
  for (const { id } of AISLES) if (!order.includes(id)) order.push(id);
  const weekOf = new Map(plans.map((p) => [p.id, p.weekStart]));
  const weeks = [...new Set(rows.flatMap((r) => weekOf.get(r.weekPlanId ?? '') ?? []))].sort();
  const chains = [...new Set(rows.flatMap((r) => r.chain ?? []))].sort();
  const shops = chains.length > 1 ? chains : [null];
  const rank = (row: ListItem) => {
    const aisle = ingredients.get(row.ingredientId ?? '')?.aisle;
    return aisle ? order.indexOf(aisle) : order.length;
  };
  const name = (row: ListItem) => ingredients.get(row.ingredientId ?? '')?.name.de ?? '';

  return (weeks.length ? weeks : [null]).flatMap((weekStart) =>
    shops.flatMap((chain) => {
      const here = rows
        .filter((r) => (weekOf.get(r.weekPlanId ?? '') ?? weeks[0] ?? null) === weekStart)
        .filter((r) => chain === null || (r.chain ?? shops[0]) === chain)
        // Typed rows keep the order they come in.
        .sort((a, b) => rank(a) - rank(b) || name(a).localeCompare(name(b), 'de') || a.part - b.part);
      if (here.length === 0) return [];
      const aisles: AisleGroup[] = [];
      for (const row of here) {
        const aisle = ingredients.get(row.ingredientId ?? '')?.aisle ?? null;
        if (aisles.at(-1)?.aisle !== aisle || aisles.length === 0) aisles.push({ aisle, rows: [] });
        aisles.at(-1)!.rows.push(row);
      }
      return [{ weekStart, chain, aisles }];
    }),
  );
}
