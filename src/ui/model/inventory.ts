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
import { FROZEN_PACK_DATE_DAYS, PACK_DATE_DAYS, THAWED_DAYS } from '../../logic/limits.ts';
import { defaultPlace, freezerSpace, isFrozenGoods } from '../../logic/place.ts';
import type { CookUses } from '../contract.ts';
import { isLoose } from '../../logic/packs.ts';
import { addDays, allocate, diffDays, dishId, fitFor, itemsForBatch, swapsFor } from './logic.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;

/**
 * The days a lot was opened, put into the freezer, taken out and divided are stored as
 * movements of nothing, besides the fields of the lot: a field holds only the last tap, and of
 * two phones the strictest day counts. Undo takes them back with the rest.
 */
type Mark = 'opened' | 'frozen' | 'thawed' | 'divided';
type Marks = Record<Mark, DateStr[]> & { out: boolean };
const markRef = (mark: Mark, day: DateStr, lotId: Id) => `${mark}|${day}|${lotId}`;
const MARK = /^(opened|frozen|thawed|divided)\|(\d{4}-\d{2}-\d{2})\|/;
/**
 * A typed pack date is a movement of nothing as well, on the lot as bought, and so is what it
 * replaces: the dates its phone knew. Of those that nothing replaces, as two phones offline
 * make them, the strictest counts, and Undo takes back only its own.
 */
const TYPED = /^dated\|(\d{4}-\d{2}-\d{2})\|/;
const REPLACED = /^replaced\|([^|]+)\|/;

/** The typed dates that count, by the lot as bought. */
function typedDates(moves: Move[]): Map<Id, { move: Id; date: DateStr }[]> {
  const live = moves.filter((m) => !m.deleted);
  const replaced = new Set(live.map((m) => REPLACED.exec(m.ref)?.[1]));
  const result = new Map<Id, { move: Id; date: DateStr }[]>();
  for (const move of live) {
    const date = TYPED.exec(move.ref)?.[1];
    if (!date || replaced.has(move.id)) continue;
    const list = result.get(move.lotId) ?? [];
    result.set(move.lotId, list);
    list.push({ move: move.id, date });
  }
  return result;
}

const earliest = (...days: (DateStr | null | undefined)[]): DateStr | null =>
  days.filter((day): day is DateStr => !!day).sort()[0] ?? null;

/** The dates of a lot and what sets the last day it is good. */
export interface LotDates {
  useBy: DateStr | null;
  /** `guess`: entered by hand without a date, so half the usual time (WP-11, "Unknown age"). */
  by: 'bought' | 'pack' | 'opened' | 'thawed' | 'freezer' | 'guess';
  boughtOn: DateStr;
  openedOn: DateStr | null;
  thawedOn: DateStr | null;
  /** This lot itself was taken out of the freezer: it cannot be in there any more. */
  out: boolean;
  /** The lot as bought, from which this one was divided: one pack, one printed date. */
  pack: Id;
}

/**
 * The calculated use-by (WP-11): most lots have no stated date, and `null` would say that they
 * keep. A lot somebody entered without a date keeps none here: WP11 guesses one, or asks.
 * Never more time than before by any order of taps.
 */
function datesOf(lot: Lot, root: Lot, ingredient: Ingredient, marks: Marks, typed: DateStr | null): LotDates {
  const { keepsDays } = ingredient;
  const openedOn = earliest(lot.openedOn, ...marks.opened);
  const thawedOn = earliest(lot.thawedOn, ...marks.thawed);
  const dated = (useBy: DateStr | null, by: LotDates['by']) => ({
    useBy,
    by,
    boughtOn: lot.gotOn,
    openedOn,
    thawedOn,
    out: marks.out,
    pack: root.id,
  });
  // The date on the pack is one for all that was divided from it.
  const pack = typed ?? (root.useByFor === 'frozen' ? null : root.useBy);
  const known = root.origin !== 'entry';
  // Of unknown age: half the usual time, as a guess. Never for raw meat and fish, and no date
  // at all for what keeps half a year.
  const guessed = !known && !ingredient.rawAnimal;
  const half = (days: number) => Math.ceil(days / 2);
  const guess = guessed && keepsDays.closed < 180 ? addDays(lot.gotOn, half(keepsDays.closed)) : null;
  const closed = pack ?? (known ? addDays(lot.gotOn, keepsDays.closed) : guess);
  let fridge = dated(closed, pack ? 'pack' : known ? 'bought' : 'guess');
  if (openedOn && (known || guessed || closed)) {
    const opened = addDays(openedOn, guessed ? half(keepsDays.opened) : keepsDays.opened);
    // Also on the same day: then no date on the pack gives more time.
    if (closed === null || opened <= closed) fridge = dated(opened, guessed ? 'guess' : 'opened');
  }
  const frozen = [...marks.frozen, ...(lot.place === 'freezer' && lot.movedOn ? [lot.movedOn] : [])].sort();
  // Frozen goods came frozen: out of the freezer only the thawed time holds, whatever the pack says.
  const bought = isFrozenGoods(ingredient);
  // Frozen when its date had passed, which only two phones or a later "wrong date" can show.
  if (!bought && frozen.length > 0 && fridge.useBy !== null && frozen[0]! > fridge.useBy) return fridge;
  if (thawedOn) {
    const after = openedOn && openedOn >= thawedOn ? addDays(openedOn, keepsDays.opened) : null;
    const thawed = earliest(addDays(thawedOn, Math.min(THAWED_DAYS, keepsDays.closed)), after)!;
    // Out again on the day it went in: it never froze.
    const never = !bought && frozen.length > 0 && thawedOn <= frozen.at(-1)!;
    return never && fridge.useBy !== null && fridge.useBy < thawed ? fridge : dated(thawed, 'thawed');
  }
  if (lot.place === 'freezer' && !isFrozenGoods(ingredient) && frozen.length > 0) {
    // Said for the frozen food when it was entered: "frozen this month".
    if (lot.useByFor === 'frozen' && !typed) return dated(lot.useBy, 'freezer');
    const days = keepsDays.frozen ?? 90;
    return dated(addDays(frozen[0]!, guessed && !pack ? half(days) : days), 'freezer');
  }
  return fridge;
}

/** By lot id; lots of an unknown ingredient are left out. */
export function lotDates(lots: Lot[], moves: Move[], ingredients: Ingredients): Map<Id, LotDates> {
  const byId = new Map(lots.map((lot) => [lot.id, lot]));
  const marked = new Map<Id, { mark: Mark; day: DateStr }[]>();
  for (const move of moves) {
    const found = move.deleted ? null : MARK.exec(move.ref);
    if (!found) continue;
    const list = marked.get(move.lotId) ?? [];
    marked.set(move.lotId, list);
    list.push({ mark: found[1] as Mark, day: found[2]! });
  }
  const typed = typedDates(moves);
  const result = new Map<Id, LotDates>();
  for (const lot of lots) {
    const ingredient = ingredients.get(lot.ingredientId);
    if (!ingredient) continue;
    const own = marked.get(lot.id) ?? [];
    // What happened to the pack before this part was divided from it happened to the part.
    const divided = earliest(...own.filter((m) => m.mark === 'divided').map((m) => m.day));
    const all = [...own];
    let root = lot;
    for (let from = lot.fromLot; from !== null; from = root.fromLot) {
      const source = byId.get(from);
      if (!source) break;
      root = source;
      all.push(...(marked.get(from) ?? []).filter((m) => !divided || m.day <= divided));
    }
    const out = own.some((m) => m.mark === 'thawed');
    const marks: Marks = { opened: [], frozen: [], thawed: [], divided: [], out };
    for (const { mark, day } of all) marks[mark].push(day);
    const date = earliest(...(typed.get(root.id) ?? []).map((one) => one.date));
    result.set(lot.id, datesOf(lot, root, ingredient, marks, date));
  }
  return result;
}

/** The last day a lot in the freezer would be good, if it were taken out today. */
export function dateIfThawed(
  lotId: Id,
  lots: Lot[],
  moves: Move[],
  ingredients: Ingredients,
  today: DateStr,
): DateStr | null {
  const ref = markRef('thawed', today, lotId);
  const thawing: Move = {
    ...{ id: ref, lotId, kind: 'use', ref, op: ref, toLot: null, grams: 0, rough: false },
    ...{ deleted: false, stamp: '', on: today, device: '' },
  };
  return lotDates(lots, [...moves, thawing], ingredients).get(lotId)?.useBy ?? null;
}

/**
 * What the app makes of a date typed from a pack: `early` and `late` are asked back once,
 * `refused` is no date such food can have.
 */
export function judgePackDate(
  ingredient: Ingredient,
  boughtOn: DateStr,
  date: DateStr,
): 'ok' | 'early' | 'late' | 'refused' {
  const days = diffDays(boughtOn, date);
  const limit = isFrozenGoods(ingredient)
    ? FROZEN_PACK_DATE_DAYS
    : PACK_DATE_DAYS.find((kind) => ingredient.keepsDays.closed <= kind.closed)!;
  if (days < 0) return 'early';
  if (days > limit.refuse) return 'refused';
  return days > limit.ask ? 'late' : 'ok';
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
  const dates = lotDates(lots, moves, ingredients);
  return lots.flatMap((lot) => {
    const grams = amountOf(lot);
    const of = dates.get(lot.id);
    if (grams <= 1e-6 || !of) return [];
    const { id, ingredientId } = lot;
    // Taken out for a cooking that stands: an Undo on the other phone puts the field back, not
    // the food.
    const place = lot.place === 'freezer' && of.out ? 'fridge' : lot.place;
    const item: StockItem = {
      id,
      ingredientId,
      grams,
      opened: of.openedOn !== null,
      useBy: of.useBy,
      place,
      level: 'exact',
    };
    return [of.thawedOn ? { ...item, thawed: true as const } : item];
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

/**
 * `enter`, `cook`, `open`, `move`, `split`, `count`, `use`, `waste` and `date`; the other actions
 * come with WP11.
 */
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
  /** How often this call has made the same portion of a lot. */
  const divided = new Map<string, number>();
  const marked = new Set<string>();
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
  const mark = (lotId: Id, what: Mark, day: DateStr) => {
    const ref = markRef(what, day, lotId);
    if (!marked.has(ref)) move(lotId, 'use', ref, 0, false);
    marked.add(ref);
  };
  /** Opened or thawed on `today`, unless the lot says an earlier day already. */
  const since = (was: DateStr | null) => earliest(was, today)!;
  const openPack = (lot: Lot) => {
    if (since(lot.openedOn) !== lot.openedOn) put(lot.id, { openedOn: today });
    mark(lot.id, 'opened', today);
  };
  for (const action of actions) {
    if (action.do === 'cook') {
      for (const use of action.uses) {
        move(use.lotId, 'use', action.batchId, use.grams, false);
        const lot = use.opens ? lotOf(use.lotId) : undefined;
        if (!lot) continue;
        // The rest of a frozen pack is thawed with it and goes into the fridge.
        if (lot.place === 'freezer') {
          put(lot.id, { place: 'fridge', movedOn: today, thawedOn: since(lot.thawedOn) });
          mark(lot.id, 'thawed', today);
        } else openPack(lot);
      }
    } else if (action.do === 'open') {
      const lot = lotOf(action.lotId);
      if (!lot) return { refused: 'gone', lotId: action.lotId };
      openPack(lot);
    } else if (action.do === 'date') {
      // The date on the pack, for all that was divided from it.
      let root = lotOf(action.lotId);
      while (root?.fromLot) root = lotOf(root.fromLot);
      if (!root) return { refused: 'gone', lotId: action.lotId };
      const food = ingredients.get(root.ingredientId);
      if (action.useBy && food?.rawAnimal && judgePackDate(food, root.gotOn, action.useBy) === 'refused')
        return { refused: 'date', lotId: action.lotId };
      // What this phone knows is replaced; what the other one types meanwhile is not.
      for (const one of typedDates(moves).get(root.id) ?? [])
        move(root.id, 'use', `replaced|${one.move}|${root.id}`, 0, false);
      if (action.useBy) move(root.id, 'use', `dated|${action.useBy}|${root.id}`, 0, false);
      else put(root.id, { useBy: null, useByFor: null });
    } else if (action.do === 'count') {
      move(action.lotId, 'count', opId, action.grams, action.rough);
    } else if (action.do === 'waste' || action.do === 'use') {
      move(action.lotId, action.do, opId, action.grams, false);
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
      const what: Mark | null = action.place === 'freezer' ? 'frozen' : thaws ? 'thawed' : null;
      const placed = {
        place: action.place,
        movedOn: today,
        ...(thaws && { thawedOn: since(lot.thawedOn) }),
      };
      if (action.do === 'move') {
        put(lot.id, placed);
        if (what) mark(lot.id, what, today);
        continue;
      }
      // "Source lot + action + how many of those this phone knows", undone ones included.
      // Two phones that freeze the portion of one dish make the same ref, and it counts once,
      // also if their amounts differ. Without a dish the amount tells portions apart.
      const start = `${lot.id}|split|${action.for ?? Math.round(action.grams)}|`;
      const number = divided.get(start) ?? 0;
      divided.set(start, number + 1);
      const ref = `${start}${moves.filter((m) => m.kind === 'split' && m.ref.startsWith(start)).length + number}`;
      // Dividing a closed pack opens it, both parts of it.
      const wasOpened = lotDates(lots, moves, ingredients).get(lot.id)!.openedOn;
      const openedOn = wasOpened ?? (isLoose(ingredient) ? null : today);
      const { ingredientId, gotOn, packGrams, useBy, useByFor, thawedOn } = lot;
      const fixed = { ref, ingredientId, origin: 'split' as const };
      const id = rowId('stock_lots', fixed);
      const dates = { gotOn, openedOn, useBy, useByFor, thawedOn };
      put(id, { ...fixed, number: 1, fromLot: lot.id, packGrams, ...dates, ...placed });
      if (openedOn !== lot.openedOn) put(lot.id, { openedOn });
      // Also if it was open already: what said so may be undone, the divided pack stays open.
      if (openedOn) mark(lot.id, 'opened', openedOn);
      mark(id, 'divided', today);
      if (what) mark(id, what, today);
      move(lot.id, 'split', ref, action.grams, false, id);
    } else if (action.do === 'enter') {
      const ref = action.ref ?? opId;
      const same = `${ref}|${action.ingredientId}|${action.packGrams}`;
      const number = (numbers.get(same) ?? 0) + 1;
      numbers.set(same, number);
      const fixed = { ref, ingredientId: action.ingredientId, packGrams: action.packGrams, number };
      const id = rowId('stock_lots', { ...fixed, origin: action.origin });
      const food = ingredients.get(action.ingredientId);
      const frozenAs = action.origin === 'entry' && action.place === 'freezer';
      const raw = food?.rawAnimal && action.useBy && !frozenAs;
      if (raw && judgePackDate(food, action.gotOn ?? today, action.useBy!) === 'refused')
        return { refused: 'date', lotId: id };
      writes.push({
        table: 'stock_lots',
        id,
        patch: {
          ...fixed,
          origin: action.origin,
          fromLot: null,
          gotOn: action.gotOn ?? today,
          place: action.place,
          // Found in the freezer: in it since today at the latest.
          movedOn: frozenAs ? today : null,
          // Frozen goods that are not in the freezer have thawed.
          thawedOn:
            food && isFrozenGoods(food) && action.place !== 'freezer' ? (action.gotOn ?? today) : null,
          openedOn: action.opened ? today : null,
          useBy: action.useBy ?? null,
          useByFor: !action.useBy ? null : frozenAs && food && !isFrozenGoods(food) ? 'frozen' : 'closed',
        },
      });
      move(id, 'add', ref, action.grams, action.rough);
    } else throw new Error(`The stand-in cannot "${action.do}" yet`);
  }
  return writes;
}

/**
 * Food that the answer to a meal out says to freeze today: asked for on its lot, as a movement of
 * nothing, so that the Undo of that step takes it back. Food still in the trolley has no lot yet.
 */
export function askToFreeze(rows: { stockId: Id; grams: number }[], lots: Lot[], opId: Id): Write[] {
  const there = new Set(lots.map((lot) => lot.id));
  return rows
    .filter(({ stockId }) => there.has(stockId))
    .map(({ stockId: lotId, grams }) => {
      const fixed = { lotId, kind: 'use' as const, ref: `asked|${Math.round(grams)}|${lotId}`, op: opId };
      const patch = { ...fixed, toLot: null, grams: 0, rough: false };
      return { table: 'stock_moves' as const, id: rowId('stock_moves', fixed), patch };
    });
}

const ASKED = /^asked\|(\d+)\|/;

/** By lot: what was asked to be frozen and has not gone into the freezer since. */
export function askedToFreeze(moves: Move[]): Map<Id, number> {
  const live = moves.filter((m) => !m.deleted);
  const frozen = new Set(live.filter((m) => m.ref.startsWith('frozen|')).map((m) => m.lotId));
  const asked = new Map<Id, Map<string, Move>>();
  // Two phones that answer the same meal out ask once.
  for (const move of live) {
    if (!ASKED.test(move.ref)) continue;
    const refs = asked.get(move.lotId) ?? new Map<string, Move>();
    asked.set(move.lotId, refs.set(move.ref, move));
  }
  return new Map(
    [...asked].map(([lotId, refs]) => {
      const first = [...refs.values()].map((m) => m.stamp).sort()[0]!;
      const since = live.filter(
        (m) => m.kind === 'split' && m.lotId === lotId && m.stamp > first && frozen.has(m.toLot!),
      );
      const grams = [...refs.keys()].reduce((sum, ref) => sum + Number(ASKED.exec(ref)![1]), 0);
      return [lotId, grams - since.reduce((sum, m) => sum + m.grams, 0)];
    }),
  );
}

/**
 * One `enter` per pack of each ticked row with an ingredient. It was bought on the day it was
 * ticked, also if "Done shopping" comes later.
 */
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
        gotOn: item.checkedPacks?.[0]?.on ?? today,
      })),
    );
  });
}

/**
 * Food is taken as it was on the day of cooking: for a dish of a past day its planned day,
 * unless somebody says another (`on`). With `lots`, what came only later is left alone.
 */
export function cookUses(
  plan: WeekPlan,
  batchIds: Id[],
  open: WeekPlan[],
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  { on, lots = [] }: { on?: DateStr; lots?: Lot[] } = {},
): CookUses {
  const lotOf = new Map(lots.map((lot) => [lot.id, lot]));
  let left = stock.map((s) => ({ ...s }));
  const date = (id: Id) => plan.batches.find((b) => b.id === id)?.cookDate ?? '';
  return [...batchIds]
    .sort((a, b) => date(a).localeCompare(date(b)))
    .map((batchId) => {
      const day = on ?? earliest(date(batchId), today) ?? today;
      // Not bought yet, still in the freezer on that day, or frozen only since.
      const there = left.filter((s) => {
        const lot = lotOf.get(s.id);
        if (!lot) return true;
        if (lot.gotOn > day || (lot.thawedOn ?? day) > day) return false;
        return !(lot.place === 'freezer' && lot.movedOn && lot.movedOn > day);
      });
      const { uses } = allocate(plan, there, recipes, ingredients, day, { open, batchId });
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
  const thawed = moves.filter((m) => !m.deleted && m.ref.startsWith('thawed|'));
  const out = new Set(thawed.map((m) => m.lotId));
  const fresh = new Set(
    lots
      .filter((l) => l.place === 'freezer' && !out.has(l.id) && (l.movedOn ?? l.gotOn) >= from)
      .map((l) => l.id),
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
  // "kase" finds "Käse", and "kaese" does too.
  const plain = (text: string) =>
    text.toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '');
  const spelled = (text: string) =>
    plain(text.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue'));
  const word = plain(query.trim());
  const has = (text: string) => plain(text).includes(word) || spelled(text).includes(word);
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
