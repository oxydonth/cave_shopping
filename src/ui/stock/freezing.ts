// What has to go into the freezer and what comes out of it (WP-11, "Reminders"), pulled
// forward without the rest of the stock. Nothing is assumed: until it is tapped, food lies
// where it was put, keeps only as long as it keeps there, and is bought again after that.
import type { DateStr, Id, StockAction, StockItem } from '../../domain/types.ts';
import { freezerSpace, isFrozenGoods } from '../../logic/place.ts';
import { openPlans } from '../model/deriveList.ts';
import { canFreeze, frozenThisWeek, toWrites } from '../model/inventory.ts';
import { addDays, allocate } from '../model/logic.ts';
import type { Change, Snapshot } from '../port.ts';

export type LineKind = 'freeze' | 'spare' | 'thaw' | 'useToday' | 'noRoom' | 'past';

export interface Line {
  kind: LineKind;
  ingredientId: Id;
  grams: number;
  /** freeze, thaw: the first day it is cooked. noRoom: the last day it keeps. */
  day?: DateStr;
  /** Its time in the fridge ends today. */
  lastDay?: true;
  parts: { lotId: Id; grams: number }[];
}

/** Less than this is not worth a line: the rest of adding fractions of grams. */
const NEARLY = 0.5;

/** Room (`freezerSpace`) that is left this week. */
function roomLeft(s: Snapshot, today: DateStr): number {
  // The week that was last shopped for.
  const trip = s.plans
    .filter((p) => p.shoppingDay <= today)
    .sort((a, b) => b.shoppingDay.localeCompare(a.shoppingDay))[0];
  const week = s.settings.freezerWeek;
  const limit = week && week.weekStart === trip?.weekStart ? week.grams : s.settings.freezerGrams;
  const from = trip?.shoppingDay ?? today;
  return Math.max(0, limit - frozenThisWeek(s.lots, s.moves, s.householdItems, s.ingredients, from));
}

function calculate(s: Snapshot, today: DateStr): Line[] {
  const open = openPlans(s, today);
  const uses = open.flatMap((plan) => {
    const others = open.filter((p) => p.id !== plan.id);
    return allocate(plan, s.stock, s.recipes, s.ingredients, today, { open: others }).uses;
  });
  const items = new Map(s.stock.map((item) => [item.id, item]));
  const lines = new Map<string, Line>();
  const add = (kind: LineKind, item: StockItem, grams: number, day?: DateStr) => {
    const key = `${kind}|${item.ingredientId}`;
    const line = lines.get(key) ?? { kind, ingredientId: item.ingredientId, grams: 0, parts: [] };
    lines.set(key, line);
    line.grams += grams;
    line.parts.push({ lotId: item.id, grams });
    // Cooking days come in order; of what cannot be frozen the first to end counts.
    if (day !== undefined && (line.day === undefined || day < line.day)) line.day = day;
    if (kind === 'freeze' && item.useBy === today) line.lastDay = true;
  };

  let room = roomLeft(s, today);
  /** As much of it as still fits goes into a line of that kind; the rest is returned. */
  const fill = (kind: 'freeze' | 'spare', item: StockItem, grams: number, day?: DateStr): number => {
    const each = freezerSpace(s.ingredients.get(item.ingredientId)!, 1);
    const fits = Math.min(grams, room / each);
    if (fits < NEARLY) return grams;
    room -= fits * each;
    add(kind, item, fits, day);
    return grams - fits;
  };

  // For cooking: first what is cooked first, it gets the room.
  const wanted = new Map<string, { item: StockItem; date: DateStr; grams: number }>();
  for (const use of uses) {
    if (!use.freeze) continue;
    const key = `${use.date}|${use.stockId}`;
    const one = wanted.get(key) ?? { item: items.get(use.stockId)!, date: use.date, grams: 0 };
    wanted.set(key, one);
    one.grams += use.grams;
  }
  for (const [, { item, date, grams }] of [...wanted].sort(([a], [b]) => a.localeCompare(b))) {
    if (canFreeze(item, s.ingredients.get(item.ingredientId)!, today) !== true) continue;
    const rest = fill('freeze', item, grams, date);
    if (rest >= NEARLY) add('noRoom', item, rest, item.useBy!);
  }

  const taken = new Map<Id, number>();
  for (const use of uses) taken.set(use.stockId, (taken.get(use.stockId) ?? 0) + use.grams);
  const tomorrow = addDays(today, 1);
  for (const item of s.stock) {
    const ingredient = s.ingredients.get(item.ingredientId)!;
    const isRaw = ingredient.rawAnimal;
    // No date: nobody knows how old it is. Nothing is said, and it is never frozen.
    if (item.useBy === null) continue;
    if ((isRaw || item.thawed) && item.useBy < today) {
      if (item.grams >= NEARLY) add('past', item, item.grams);
      continue;
    }
    if (!isRaw || item.place === 'freezer' || item.useBy !== today) continue;
    // What no dish takes: its last day.
    const spare = item.grams - (taken.get(item.id) ?? 0);
    if (spare < NEARLY) continue;
    const frozen = ingredient.keepsDays.frozen !== undefined;
    const rest = frozen && canFreeze(item, ingredient, today) === true ? fill('spare', item, spare) : spare;
    if (rest >= NEARLY) add('useToday', item, rest);
  }

  // Out of the freezer the day before; what is for today and still there, too.
  for (const use of uses) {
    const item = items.get(use.stockId)!;
    const ingredient = s.ingredients.get(item.ingredientId)!;
    if (use.freeze || use.date > tomorrow || item.place !== 'freezer' || isFrozenGoods(ingredient)) continue;
    add('thaw', item, use.grams, use.date);
  }

  const order: LineKind[] = ['past', 'thaw', 'freeze', 'spare', 'useToday', 'noRoom'];
  return [...lines.values()].sort(
    (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.ingredientId.localeCompare(b.ingredientId),
  );
}

const known = new WeakMap<Snapshot, { today: DateStr; lines: Line[] }>();
/** Asked for by the card and by the page that holds it: calculated once. */
export function freezeLines(s: Snapshot, today: DateStr): Line[] {
  let one = known.get(s);
  if (!one || one.today !== today) known.set(s, (one = { today, lines: calculate(s, today) }));
  return one.lines;
}

/** The tap on a line: a part of a pack leaves it, all of it moves as it is. */
function actionsFor(line: Line, stock: StockItem[]): StockAction[] {
  if (line.kind === 'past') return line.parts.map((part) => ({ do: 'waste', ...part }));
  const place = line.kind === 'thaw' ? ('fridge' as const) : ('freezer' as const);
  const left = new Map(stock.map((item) => [item.id, item.grams]));
  // One part per pack: two dishes can want the same one.
  const perLot = new Map<Id, number>();
  for (const { lotId, grams } of line.parts) perLot.set(lotId, (perLot.get(lotId) ?? 0) + grams);
  return [...perLot].map(([lotId, grams]) =>
    grams >= left.get(lotId)! - NEARLY ? { do: 'move', lotId, place } : { do: 'split', lotId, grams, place },
  );
}

/**
 * What the tap on a line stores, as one step. `s` is the newest data, not what the card
 * showed: what the other phone did first stays. `gone` if there is nothing left to store.
 */
export function storeLine(
  s: Snapshot,
  today: DateStr,
  { kind, ingredientId }: Pick<Line, 'kind' | 'ingredientId'>,
  opId: Id,
): Change | 'gone' | 'refused' {
  const line = freezeLines(s, today).find((l) => l.kind === kind && l.ingredientId === ingredientId);
  if (!line) return 'gone';
  const puts = toWrites(actionsFor(line, s.stock), s.lots, s.moves, s.ingredients, opId, today);
  return 'refused' in puts ? 'refused' : { opId, kind: 'rows', puts };
}
