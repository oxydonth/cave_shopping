// What has to go into the freezer and what comes out of it (WP-11, "Reminders"), pulled
// forward without the rest of the stock. Nothing is assumed: until it is tapped, food lies
// where it was put, keeps only as long as it keeps there, and is bought again after that.
import type { DateStr, Id, StockAction, StockItem } from '../../domain/types.ts';
import { freezerSpace, isFrozenGoods } from '../../logic/place.ts';
import { openPlans } from '../model/deriveList.ts';
import {
  askedToFreeze,
  canFreeze,
  frozenThisWeek,
  lotDates,
  toWrites,
  dateIfThawed,
  type LotDates,
} from '../model/inventory.ts';
import { addDays, allocate } from '../model/logic.ts';
import type { Change, Snapshot } from '../port.ts';
import { onlyTaste } from './rows.ts';

/** `dated`: no alarm, only the date of a pack that gives more time than we would. */
export type LineKind = 'freeze' | 'spare' | 'thaw' | 'useToday' | 'noRoom' | 'past' | 'dated';

export interface Line {
  kind: LineKind;
  ingredientId: Id;
  grams: number;
  /** freeze, thaw: the first day it is cooked. noRoom: the last day it keeps. */
  day?: DateStr;
  /** Its time in the fridge ends today. */
  lastDay?: true;
  /** past, dated: the last day of the packs, and what set it. */
  dates?: Pick<LotDates, 'by' | 'boughtOn'> & { since: DateStr; until: DateStr };
  /** `for`: the dish that takes this part. `pack`: of which bought pack it is, on lines with `dates`. */
  parts: { lotId: Id; grams: number; for?: Id; pack?: Id }[];
}

/**
 * One line, one question: by kind and food, and what is about a date also by its days, so that
 * two packs of the same food with the same date are asked about once.
 */
export const lineKey = ({
  kind,
  ingredientId,
  dates,
}: Pick<Line, 'kind' | 'ingredientId' | 'dates'>): string =>
  [kind, ingredientId, dates?.by, dates?.boughtOn, dates?.since, dates?.until].filter(Boolean).join('|');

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
  const add = (
    kind: LineKind,
    item: StockItem,
    grams: number,
    { day, dates, pack, dish }: { day?: DateStr; dates?: Line['dates']; pack?: Id; dish?: Id } = {},
  ) => {
    const key = lineKey({ kind, ingredientId: item.ingredientId, ...(dates && { dates }) });
    const line = lines.get(key) ?? { kind, ingredientId: item.ingredientId, grams: 0, parts: [] };
    if (dates) line.dates = dates;
    lines.set(key, line);
    line.grams += grams;
    line.parts.push({ lotId: item.id, grams, ...(dish && { for: dish }), ...(pack && { pack }) });
    // Cooking days come in order; of what cannot be frozen the first to end counts.
    if (day !== undefined && (line.day === undefined || day < line.day)) line.day = day;
    if ((kind === 'freeze' || kind === 'spare') && item.useBy === today) line.lastDay = true;
  };

  let room = roomLeft(s, today);
  /** As much of it as still fits goes into a line of that kind; the rest is returned. */
  const fill = (
    kind: 'freeze' | 'spare',
    item: StockItem,
    grams: number,
    of?: { day: DateStr; dish: Id },
  ): number => {
    const each = freezerSpace(s.ingredients.get(item.ingredientId)!, 1);
    const fits = Math.min(grams, room / each);
    if (fits < NEARLY) return grams;
    room -= fits * each;
    add(kind, item, fits, of);
    return grams - fits;
  };

  // For cooking: first what is cooked first, it gets the room. Each dish gets a portion of its own.
  const wanted = new Map<string, { item: StockItem; date: DateStr; dish: Id; grams: number }>();
  for (const use of uses) {
    if (!use.freeze) continue;
    const key = `${use.date}|${use.batchId}|${use.stockId}`;
    const item = items.get(use.stockId)!;
    const one = wanted.get(key) ?? { item, date: use.date, dish: use.batchId, grams: 0 };
    wanted.set(key, one);
    one.grams += use.grams;
  }
  for (const [, { item, date, dish, grams }] of [...wanted].sort(([a], [b]) => a.localeCompare(b))) {
    if (canFreeze(item, s.ingredients.get(item.ingredientId)!, today) !== true) continue;
    const rest = fill('freeze', item, grams, { day: date, dish });
    if (rest >= NEARLY) add('noRoom', item, rest, { day: item.useBy! });
  }

  const taken = new Map<Id, number>();
  for (const use of uses) taken.set(use.stockId, (taken.get(use.stockId) ?? 0) + use.grams);
  const tomorrow = addDays(today, 1);
  const dates = lotDates(s.lots, s.moves, s.ingredients);
  const asked = askedToFreeze(s.moves);
  for (const item of s.stock) {
    const ingredient = s.ingredients.get(item.ingredientId)!;
    const isRaw = ingredient.rawAnimal;
    // No date: nobody knows how old it is. Nothing is said, and it is never frozen.
    if (item.useBy === null) continue;
    const { by, pack, boughtOn, openedOn, thawedOn } = dates.get(item.id)!;
    // Frozen food past its time is nothing to throw away.
    const past = (isRaw || item.thawed) && item.useBy < today && !onlyTaste(item, by, ingredient);
    if (past && item.grams < NEARLY) continue;
    const movedOn = s.lots.find((lot) => lot.id === item.id)!.movedOn;
    const starts = { bought: boughtOn, guess: boughtOn, pack: boughtOn, opened: openedOn };
    const since = { ...starts, thawed: thawedOn, freezer: movedOn }[by];
    const of = { by, boughtOn, since: since ?? boughtOn, until: item.useBy };
    if (past) {
      add('past', item, item.grams, { dates: of, pack });
      continue;
    }
    // A date from the pack that gives more time than we would can still be a typing mistake.
    const longer = by === 'pack' && item.useBy > addDays(boughtOn, ingredient.keepsDays.closed);
    if (isRaw && longer && item.place !== 'freezer' && item.grams >= NEARLY)
      add('dated', item, item.grams, { dates: of, pack });
    if (item.place === 'freezer') continue;
    // What no dish takes: raw food on its last day, and what a meal out left to freeze.
    const lastDay = !!isRaw && item.useBy === today;
    const can = canFreeze(item, ingredient, today) === true;
    const wanted = can ? (asked.get(item.id) ?? 0) : 0;
    const free = item.grams - (taken.get(item.id) ?? 0);
    const spare = lastDay ? free : Math.min(free, wanted);
    if (spare < NEARLY) continue;
    const frozen = ingredient.keepsDays.frozen !== undefined;
    const rest = frozen && can ? fill('spare', item, spare) : spare;
    if (rest < NEARLY) continue;
    if (lastDay) add('useToday', item, rest);
    else add('noRoom', item, rest, { day: item.useBy });
  }

  // Out of the freezer the day before; what is for today and still there, too.
  for (const use of uses) {
    const item = items.get(use.stockId)!;
    const ingredient = s.ingredients.get(item.ingredientId)!;
    if (use.freeze || use.date > tomorrow || item.place !== 'freezer' || isFrozenGoods(ingredient)) continue;
    // Put in today it has not frozen, so out again it has only its days in the fridge: wait
    // until it is then still good for its dish.
    const after = dateIfThawed(item.id, s.lots, s.moves, s.ingredients, today);
    if (after !== null && after < use.date) continue;
    add('thaw', item, use.grams, { day: use.date, dish: use.batchId });
  }

  // The quiet lines last: what comes and goes with them moves no other line.
  const order: LineKind[] = ['past', 'thaw', 'freeze', 'spare', 'useToday', 'noRoom', 'dated'];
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
  if (line.kind === 'past') return line.parts.map(({ lotId, grams }) => ({ do: 'waste', lotId, grams }));
  const place = line.kind === 'thaw' ? ('fridge' as const) : ('freezer' as const);
  const left = new Map(stock.map((item) => [item.id, item.grams]));
  let { parts } = line;
  // What comes out of the freezer comes out in one piece, although two dishes want it.
  if (line.kind === 'thaw') {
    parts = [...new Set(parts.map((part) => part.lotId))].map((lotId) => {
      const of = parts.filter((part) => part.lotId === lotId);
      const dishes = [...new Set(of.map((part) => part.for))].sort().join('+');
      return { lotId, grams: of.reduce((sum, part) => sum + part.grams, 0), for: dishes };
    });
  }
  return parts.map(({ lotId, grams, for: of }) => {
    // What no dish takes is one rest, whatever amount each phone makes of it.
    const dish = of ?? (line.kind === 'spare' ? 'spare' : undefined);
    const there = left.get(lotId)!;
    left.set(lotId, there - grams);
    if (grams >= there - NEARLY) return { do: 'move', lotId, place };
    return { do: 'split', lotId, grams, place, ...(dish && { for: dish }) };
  });
}

/** Which line was tapped. */
export type Tapped = Pick<Line, 'kind' | 'ingredientId' | 'dates'>;

/**
 * What the tap on a line stores, as one step. `s` is the newest data, not what the card
 * showed: what the other phone did first stays. `gone` if there is nothing left to store.
 * With `packDate` the tap is "Wrong date" or "Change date": what the pack says.
 */
export function storeLine(
  s: Snapshot,
  today: DateStr,
  tapped: Tapped,
  opId: Id,
  packDate?: DateStr,
): Change | 'gone' | 'refused' {
  const line = freezeLines(s, today).find((l) => lineKey(l) === lineKey(tapped));
  if (!line) return 'gone';
  // A typed date counts for every pack of the line.
  const packs = [...new Map(line.parts.map((part) => [part.pack, part.lotId])).values()];
  const actions: StockAction[] = packDate
    ? packs.map((lotId) => ({ do: 'date', lotId, useBy: packDate }))
    : actionsFor(line, s.stock);
  const puts = toWrites(actions, s.lots, s.moves, s.ingredients, opId, today);
  return 'refused' in puts ? 'refused' : { opId, kind: 'rows', puts };
}
