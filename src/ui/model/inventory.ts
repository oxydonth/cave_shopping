// Stand-ins for src/inventory (WP11), with the signatures of docs/plans/WP-11.md,
// section 3, until it is merged; then re-exports. Much simpler than the real ones.
import type {
  DateStr,
  HouseholdItem,
  Id,
  Ingredient,
  ListItem,
  Lot,
  Move,
  Person,
  Recipe,
  StockAction,
  StockItem,
  WeekPlan,
  Write,
} from '../../domain/types.ts';
// Not from the index: that would put the whole sync engine into the release.
import { rowId } from '../../sync/ids.ts';
import { THAWED_DAYS } from '../../logic/limits.ts';
import { defaultPlace, freezerSpace, isFrozenGoods } from '../../logic/place.ts';
import type { CookUses } from '../contract.ts';
import { isLoose } from '../../logic/packs.ts';
import { addDays, allocate, dishId, fitFor, itemsForBatch, swapsFor } from './logic.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;

/**
 * The last day a lot is good (WP-11, "Calculated use-by"): most have no stated date, and
 * `null` would say that they keep. A lot somebody entered without a date keeps none here:
 * WP11 guesses one, or asks.
 */
function useByOf(lot: Lot, ingredient: Ingredient): DateStr | null {
  const { keepsDays } = ingredient;
  if (lot.thawedOn) return addDays(lot.thawedOn, Math.min(THAWED_DAYS, keepsDays.closed));
  if (lot.place === 'freezer' && lot.movedOn && !isFrozenGoods(ingredient))
    return lot.useByFor === 'frozen' ? lot.useBy : addDays(lot.movedOn, keepsDays.frozen ?? 90);
  const known = lot.origin !== 'entry';
  const closed = lot.useBy ?? (known ? addDays(lot.gotOn, keepsDays.closed) : null);
  if (!lot.openedOn || !(known || (ingredient.rawAnimal && closed))) return closed;
  const opened = addDays(lot.openedOn, keepsDays.opened);
  return closed !== null && closed < opened ? closed : opened;
}

export function stockItems(
  lots: Lot[],
  moves: Move[],
  ingredients: Ingredients,
  today: DateStr,
): StockItem[] {
  void today;
  const live = [...moves].filter((m) => !m.deleted).sort((a, b) => a.stamp.localeCompare(b.stamp));
  // One tap counts once per `ref`, even from two phones: the first `op`.
  const first = new Map<string, Id>();
  for (const m of live) if (!first.has(`${m.kind}|${m.ref}`)) first.set(`${m.kind}|${m.ref}`, m.op);
  const byId = new Map(lots.map((lot) => [lot.id, lot]));
  const amounts = new Map<Id, number>();
  /** What a `split` really took, by the lot it made: less than asked if less was there. */
  const taken = new Map<Id, number>();
  const amountOf = (lot: Lot): number => {
    let grams = amounts.get(lot.id);
    if (grams !== undefined) return grams;
    const from = lot.fromLot === null ? undefined : byId.get(lot.fromLot);
    if (from) amountOf(from);
    grams = taken.get(lot.id) ?? 0;
    for (const m of live) {
      if (m.lotId !== lot.id || first.get(`${m.kind}|${m.ref}`) !== m.op) continue;
      if (m.kind === 'add') grams += m.grams;
      else if (m.kind === 'count') grams = m.grams;
      else {
        if (m.kind === 'split' && m.toLot) taken.set(m.toLot, Math.min(grams, m.grams));
        grams = Math.max(0, grams - m.grams);
      }
    }
    amounts.set(lot.id, grams);
    return grams;
  };
  return lots.flatMap((lot) => {
    const grams = amountOf(lot);
    const ingredient = ingredients.get(lot.ingredientId);
    if (grams <= 1e-6 || !ingredient) return [];
    const { id, ingredientId, place, openedOn, thawedOn } = lot;
    const useBy = useByOf(lot, ingredient);
    const item: StockItem = {
      id,
      ingredientId,
      grams,
      opened: openedOn !== null,
      useBy,
      place,
      level: 'exact',
    };
    return [thawedOn ? { ...item, thawed: true as const } : item];
  });
}

/** The one check for every way to freeze (WP-11): never what was thawed, is too old or of unknown age. */
export function canFreeze(
  item: Pick<StockItem, 'thawed' | 'useBy'>,
  ingredient: Ingredient,
  today: DateStr,
): true | 'thawed' | 'pastDate' | 'dateNeeded' {
  if (item.thawed) return 'thawed';
  if (item.useBy === null) return ingredient.rawAnimal ? 'dateNeeded' : true;
  return item.useBy < today ? 'pastDate' : true;
}

/** `enter`, `cook`, `move`, `split` and `waste`; the other actions come with WP11. */
export function toWrites(
  actions: StockAction[],
  lots: Lot[],
  moves: Move[],
  ingredients: Ingredients,
  opId: Id,
  today: DateStr,
): Write[] | { refused: string; lotId: Id } {
  const writes: Write[] = [];
  const lotOf = (id: Id) => lots.find((lot) => lot.id === id);
  const put = (id: Id, patch: Record<string, unknown>) => writes.push({ table: 'stock_lots', id, patch });
  /** How often this call has divided a lot. */
  const divided = new Map<Id, number>();
  const numbers = new Map<string, number>();
  const move = (
    lotId: Id,
    kind: Move['kind'],
    ref: Id,
    grams: number,
    rough: boolean,
    toLot: Id | null = null,
  ) => {
    const fixed = { lotId, kind, ref, op: opId };
    writes.push({
      table: 'stock_moves',
      id: rowId('stock_moves', fixed),
      patch: { ...fixed, toLot, grams, rough },
    });
  };
  for (const action of actions) {
    if (action.do === 'cook') {
      for (const use of action.uses) {
        move(use.lotId, 'use', action.batchId, use.grams, false);
        const lot = use.opens ? lotOf(use.lotId) : undefined;
        if (!lot) continue;
        // The rest of a frozen pack is thawed with it and goes into the fridge.
        if (lot.place === 'freezer') put(lot.id, { place: 'fridge', movedOn: today, thawedOn: today });
        else if (!lot.openedOn) put(lot.id, { openedOn: today });
      }
    } else if (action.do === 'waste') {
      move(action.lotId, 'waste', opId, action.grams, false);
    } else if (action.do === 'move' || action.do === 'split') {
      const lot = lotOf(action.lotId);
      const ingredient = lot && ingredients.get(lot.ingredientId);
      const item = lot && stockItems(lots, moves, ingredients, today).find((one) => one.id === lot.id);
      if (!lot || !ingredient || !item) return { refused: 'gone', lotId: action.lotId };
      if (action.place === 'freezer') {
        const can = canFreeze(item, ingredient, today);
        if (can !== true) return { refused: can, lotId: lot.id };
      }
      const thaws = lot.place === 'freezer' && action.place !== 'freezer';
      const placed = { place: action.place, movedOn: today, ...(thaws && { thawedOn: today }) };
      if (action.do === 'move') {
        put(lot.id, placed);
        continue;
      }
      // "Source lot + action + how many of those this phone knows", undone ones included.
      const start = `${lot.id}|split|`;
      const number = divided.get(lot.id) ?? 0;
      divided.set(lot.id, number + 1);
      const ref = `${start}${moves.filter((m) => m.kind === 'split' && m.ref.startsWith(start)).length + number}`;
      // Dividing a closed pack opens it, both parts of it.
      const openedOn = lot.openedOn ?? (isLoose(ingredient) ? null : today);
      const { ingredientId, gotOn, packGrams, useBy, useByFor, thawedOn } = lot;
      const fixed = { ref, ingredientId, origin: 'split' as const };
      const id = rowId('stock_lots', fixed);
      const dates = { gotOn, openedOn, useBy, useByFor, thawedOn };
      put(id, { ...fixed, number: 1, fromLot: lot.id, packGrams, ...dates, ...placed });
      if (openedOn !== lot.openedOn) put(lot.id, { openedOn });
      move(lot.id, 'split', ref, action.grams, false, id);
    } else if (action.do === 'enter') {
      const ref = action.ref ?? opId;
      const same = `${ref}|${action.ingredientId}|${action.packGrams}`;
      const number = (numbers.get(same) ?? 0) + 1;
      numbers.set(same, number);
      const fixed = { ref, ingredientId: action.ingredientId, packGrams: action.packGrams, number };
      const id = rowId('stock_lots', { ...fixed, origin: action.origin });
      writes.push({
        table: 'stock_lots',
        id,
        patch: {
          ...fixed,
          origin: action.origin,
          fromLot: null,
          gotOn: action.gotOn ?? today,
          place: action.place,
          movedOn: null,
          thawedOn: null,
          openedOn: action.opened ? today : null,
          useBy: action.useBy ?? null,
          useByFor: action.useBy ? 'closed' : null,
        },
      });
      move(id, 'add', ref, action.grams, action.rough);
    } else throw new Error(`The stand-in cannot "${action.do}" yet`);
  }
  return writes;
}

/** One `enter` per pack of each ticked row with an ingredient. */
export function boughtActions(items: ListItem[], ingredients: Ingredients, today: DateStr): StockAction[] {
  return items.flatMap((item) => {
    const ingredient = ingredients.get(item.ingredientId ?? '');
    if (!item.checked || !ingredient) return [];
    return (item.checkedPacks ?? item.packs).flatMap(({ grams, count }) =>
      Array.from({ length: count }, (): StockAction => ({
        do: 'enter',
        ingredientId: ingredient.id,
        grams,
        packGrams: grams,
        rough: false,
        opened: false,
        place: defaultPlace(ingredient, false),
        origin: 'bought',
        ref: item.id,
        gotOn: today,
      })),
    );
  });
}

export function cookUses(
  plan: WeekPlan,
  batchIds: Id[],
  open: WeekPlan[],
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
): CookUses {
  let left = stock.map((s) => ({ ...s }));
  const date = (id: Id) => plan.batches.find((b) => b.id === id)?.cookDate ?? '';
  return [...batchIds]
    .sort((a, b) => date(a).localeCompare(date(b)))
    .map((batchId) => {
      const { uses } = allocate(plan, left, recipes, ingredients, today, { open, batchId });
      left = left.map((s) => ({
        ...s,
        grams: s.grams - uses.filter((u) => u.stockId === s.id).reduce((a, u) => a + u.grams, 0),
      }));
      return {
        batchId,
        uses: uses.map((u) => {
          const ingredient = ingredients.get(u.ingredientId)!;
          // Frozen goods are taken out of their bag and go back; loose food has no pack to open.
          const inFreezer = stock.find((s) => s.id === u.stockId)!.place === 'freezer';
          const opens = !isFrozenGoods(ingredient) && (inFreezer || !isLoose(ingredient));
          return { lotId: u.stockId, grams: u.grams, opens };
        }),
      };
    });
}

/** The stock free for new dishes: what the other weeks and the rest of this one do not need. */
export function planningStock(
  forPlan: WeekPlan | null,
  open: WeekPlan[],
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  leaveOut: Id[] = [],
): StockItem[] {
  const plan = forPlan ?? {
    id: '',
    weekStart: today,
    shoppingDay: today,
    batches: [],
    meals: [],
    guests: [],
  };
  const own = { ...plan, batches: plan.batches.filter((b) => !leaveOut.includes(b.id)) };
  return allocate(own, stock, recipes, ingredients, today, { open }).free;
}

/** Room (`freezerSpace`) taken by what went into the freezer since `from`, the plan's shopping day. */
export function frozenThisWeek(
  lots: Lot[],
  moves: Move[],
  notes: HouseholdItem[],
  ingredients: Ingredients,
  from: DateStr,
): number {
  const fresh = new Set(
    lots.filter((l) => l.place === 'freezer' && (l.movedOn ?? l.gotOn) >= from).map((l) => l.id),
  );
  // All lots are counted: what was split off gets its grams from the one it came from.
  const food = stockItems(lots, moves, ingredients, from)
    .filter((s) => fresh.has(s.id))
    .reduce((a, s) => a + freezerSpace(ingredients.get(s.ingredientId)!, s.grams), 0);
  return notes.filter((n) => n.place === 'freezer' && !n.thrownOn).reduce((a, n) => a + (n.grams ?? 0), food);
}

export function searchItems(
  query: string,
  ingredients: Ingredients,
  aliases: Record<Id, string[]>,
  notes: HouseholdItem[],
): { ingredientId?: Id; noteId?: Id }[] {
  const word = query.trim().toLowerCase();
  const has = (text: string) => text.toLowerCase().includes(word);
  return [
    ...[...ingredients.values()]
      .filter((i) => !i.retired && [i.name.de, i.name.en, ...(aliases[i.id] ?? [])].some(has))
      .map((i) => ({ ingredientId: i.id })),
    ...notes.filter((n) => has(n.text)).map((n) => ({ noteId: n.id })),
  ];
}

export interface CookOption {
  recipeId: Id;
  score: number;
  covered: number;
  missing: { ingredientId: Id; grams: number }[];
  unsure: Id[];
  usesSoon: Id[];
  thaw: Id[];
  without: { personId: Id; ingredientIds: Id[] }[];
}

export interface RankInput {
  recipes: Recipes;
  ingredients: Ingredients;
  stock: StockItem[];
  people: Person[];
  eaters: Id[];
  today: DateStr;
  cookDate: DateStr;
}

/** Dishes that fit everyone eating, those with least missing first. */
export function rankByStock(input: RankInput): CookOption[] {
  const eaters = input.people.filter((p) => input.eaters.includes(p.id));
  const options = [...input.recipes.values()].flatMap((recipe): CookOption[] => {
    const fits = eaters.map((p) => ({ personId: p.id, ...fitFor(recipe, p, input.ingredients) }));
    if (recipe.retired || fits.some((f) => !f.fits)) return [];
    const batch = {
      id: 'trial',
      recipeId: recipe.id,
      scale: eaters.length / 2,
      cookDate: input.cookDate,
      swaps: swapsFor(recipe, eaters, input.ingredients),
    };
    const meals = fits.map((f) => ({
      personId: f.personId,
      date: input.cookDate,
      slot: 'dinner' as const,
      kind: 'batch' as const,
      batchId: batch.id,
      share: 1 / eaters.length,
      without: f.without,
    }));
    const plan = {
      id: '',
      weekStart: input.cookDate,
      shoppingDay: input.cookDate,
      batches: [batch],
      meals,
      guests: [],
    };
    const items = itemsForBatch(plan, batch.id, input.recipes, input.ingredients);
    const missing = items.flatMap((item) => {
      const have = input.stock
        .filter((s) => s.ingredientId === item.ingredientId)
        .reduce((a, s) => a + s.grams, 0);
      return have >= 0.95 * item.grams ? [] : [{ ingredientId: item.ingredientId, grams: item.grams - have }];
    });
    const covered = items.length ? 1 - missing.length / items.length : 0;
    return [
      {
        recipeId: recipe.id,
        score: covered,
        covered,
        missing,
        unsure: [],
        usesSoon: [],
        thaw: [],
        without: fits
          .filter((f) => f.without.length)
          .map((f) => ({ personId: f.personId, ingredientIds: f.without })),
      },
    ];
  });
  const group = (o: CookOption) => (o.missing.length === 0 ? 0 : o.missing.length <= 2 ? 1 : 2);
  const key = (o: CookOption) => dishId(input.recipes.get(o.recipeId)!);
  return options.sort((a, b) => group(a) - group(b) || b.score - a.score || key(a).localeCompare(key(b)));
}
