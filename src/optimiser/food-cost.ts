// What the uses of one food cost in a week: first what is at home, then whole packs. The quick form of
// `allocate` for the search, which asks it some hundred thousand times; the exact check has the last word.
import { keeping } from '../logic/allocation.ts';
import { BROKEN, ON_THE_DAY, PER_MISSED } from './limits.ts';
import { bestThrough, pieceAt, tableFor } from './packs.ts';
import { lossOf, type Food, type World } from './world.ts';

const EPSILON = 1e-6;

/** One kind of use: when, and what may be done for it. Amounts are kept apart, one for each place. */
export interface Place {
  /** Day of the week on which it is cooked. */
  day: number;
  raw: boolean;
  garnish: boolean;
  lastDinner: boolean;
  nextTrip: boolean;
  /** How food from the trip gets there. */
  how: 'fresh' | 'freeze' | 'later' | 'never';
  /** A dish that nobody chooses here: what it lacks of a speciality item goes on that item's own list. */
  isKept: boolean;
}

export function placeFor(
  food: Food,
  tripAt: number,
  use: { day: number; raw: boolean; garnish: boolean; lastDinner: boolean; nextTrip: boolean },
  isKept = false,
): Place {
  const { day, raw, garnish, lastDinner, nextTrip } = use;
  const found = keeping(food.ingredient, raw, garnish, day - tripAt);
  const how =
    nextTrip || found === 'garnish'
      ? 'later'
      : found === 'no'
        ? 'never'
        : found === 'freeze'
          ? found
          : 'fresh';
  return { day, raw, garnish, lastDinner, nextTrip, how, isKept: isKept && food.special !== null };
}
/** As `allocate` serves them: what the next trip can bring last, then by day, raw before cooked. */
export const comparePlaces = (a: Place, b: Place): number =>
  Number(a.nextTrip) - Number(b.nextTrip) ||
  a.day - b.day ||
  Number(b.raw) - Number(a.raw) ||
  Number(b.garnish) - Number(a.garnish) ||
  Number(a.lastDinner) - Number(b.lastDinner) ||
  Number(a.isKept) - Number(b.isKept);

/** Whether only the sum of all uses matters. */
export const isSimple = (food: Food, places: readonly Place[]): boolean => {
  if (food.lots.length > 0 || food.isFrozenGoods || food.special !== null) return false;
  const days = places.map((place) => place.day);
  return (
    places.every((place) => place.how === 'fresh') && Math.max(...days) - Math.min(...days) <= food.goods.span
  );
};

/** The last day of the week. */
const LAST = 6;
/** Earlier than any day. */
const NOT_YET = -1e6;

/** One for each search, as it holds its working memory. `shops` are positions in the world's chains. */
export function createFoodCost(world: World, shops: readonly number[], mostPlaces: number) {
  const { tripAt, todayAt } = world;
  const { spoilWeight } = world.input;
  const mostLots = Math.max(0, ...[...world.lotsOf.values()].map((lots) => lots.length));
  const left = new Float64Array(mostLots);
  const begun = new Float64Array(mostLots);
  const rest = new Float64Array(mostPlaces);
  /** Room in the freezer that the last answer takes. */
  let room = 0;
  /** Grams that it could not find anywhere. */
  let missing = 0;

  const broken = (grams: number): number => {
    missing += grams;
    return BROKEN + PER_MISSED.gram * grams;
  };

  /** The price of an amount that is used while one pack is open. */
  function simple(food: Food, grams: number): number {
    if (grams <= EPSILON) return 0;
    let best = Infinity;
    let weight = 0;
    for (const shop of shops) {
      let table = food.tables[shop];
      if (!table) continue;
      if (grams > table.most) {
        table = tableFor(food.units[shop]!, food.goods, 2 * grams);
        food.tables[shop] = table;
        if (!table) continue;
      }
      const at = pieceAt(table, grams);
      if (at < 0) continue;
      const cost = table.base[at]! + table.slope[at]! * grams;
      if (cost < best) {
        best = cost;
        weight = table.weight[at]!;
      }
    }
    if (best === Infinity) return broken(grams);
    if (food.isFrozenGoods) room += food.room * (weight < 0 ? grams : weight);
    return best;
  }

  /** Takes what it can from home. Returns what will spoil, in cents, and leaves the rest in `rest`. */
  function fromHome(food: Food, places: readonly Place[]): number {
    const { lots } = food;
    const count = lots.length;
    for (let n = 0; n < count; n++) {
      left[n] = lots[n]!.grams;
      begun[n] = NOT_YET;
    }
    for (let at = 0; at < places.length; at++) {
      let needed = rest[at]!;
      if (needed <= EPSILON) continue;
      const { day, raw } = places[at]!;
      for (let isFreezing = 0; isFreezing < 2 && needed > EPSILON; isFreezing++) {
        if (isFreezing && raw) break;
        for (;;) {
          let best = -1;
          let bestEnd = 0;
          for (let n = 0; n < count; n++) {
            if (left[n]! <= EPSILON) continue;
            const lot = lots[n]!;
            const isBegun = begun[n]! > NOT_YET;
            const end = lot.begins && isBegun ? Math.min(lot.until, begun[n]! + lot.span) : lot.until;
            if (isFreezing) {
              if (!lot.canFreeze || day <= todayAt || day > todayAt + food.freezeDays) continue;
            } else if (day > end || (raw && lot.isCold)) continue;
            if (best >= 0) {
              const other = lots[best]!;
              const byOpen =
                Number(isBegun || (lot.isOpen && !lot.isFrozen)) -
                Number(begun[best]! > NOT_YET || (other.isOpen && !other.isFrozen));
              const isEnough = left[n]! >= needed - EPSILON;
              const wasEnough = left[best]! >= needed - EPSILON;
              const bySize = isEnough
                ? wasEnough
                  ? left[n]! - left[best]!
                  : -1
                : wasEnough
                  ? 1
                  : left[best]! - left[n]!;
              if (end > bestEnd || (end === bestEnd && (byOpen < 0 || (byOpen === 0 && bySize >= 0))))
                continue;
            }
            best = n;
            bestEnd = end;
          }
          if (best < 0) break;
          const grams = Math.min(needed, left[best]!);
          left[best]! -= grams;
          needed -= grams;
          if (isFreezing) {
            room += food.room * grams;
            if (begun[best]! <= NOT_YET) begun[best] = todayAt;
          } else if (begun[best]! <= NOT_YET) begun[best] = day;
          if (needed <= EPSILON) break;
        }
      }
      rest[at] = needed;
    }
    let lost = 0;
    for (let n = 0; n < count; n++)
      if (left[n]! > EPSILON) lost += left[n]! * lossOf(lots[n]!, begun[n]! > NOT_YET, LAST);
    return lost * food.usual;
  }

  const at: number[] = [];
  const grams: number[] = [];
  const buy = (day: number, amount: number): void => {
    if (at.length > 0 && at.at(-1) === day) grams[grams.length - 1]! += amount;
    else {
      at.push(day);
      grams.push(amount);
    }
  };

  /** All costs of one food: what is bought, what comes later, and what spoils at home. */
  function full(food: Food, places: readonly Place[], amounts: ArrayLike<number>): number {
    for (let n = 0; n < places.length; n++) rest[n] = amounts[n]!;
    let cents = food.lots.length > 0 ? spoilWeight * fromHome(food, places) : 0;
    if (food.special !== null) {
      if (food.special === 'agreed') return cents;
      for (let n = 0; n < places.length; n++)
        if (rest[n]! > EPSILON && !places[n]!.isKept) cents += broken(rest[n]!);
      return cents;
    }
    at.length = 0;
    grams.length = 0;
    // Packs of frozen goods that only the dinner on the next shopping day uses wait for that trip.
    let isOnlyLast = food.isFrozenGoods;
    for (let n = 0; n < places.length && isOnlyLast; n++)
      if (rest[n]! > EPSILON && !places[n]!.lastDinner) isOnlyLast = false;
    let frozen = 0;
    for (let n = 0; n < places.length; n++) {
      if (rest[n]! <= EPSILON || places[n]!.how !== 'freeze' || isOnlyLast) continue;
      frozen += rest[n]!;
    }
    // What goes into the freezer is taken out of the pack on the day of the trip.
    if (frozen > 0) {
      buy(tripAt, frozen);
      room += food.room * frozen;
    }
    for (let n = 0; n < places.length; n++) {
      const amount = rest[n]!;
      if (amount <= EPSILON) continue;
      const { day, how, garnish, nextTrip } = places[n]!;
      if (how === 'later' || (isOnlyLast && how !== 'never')) {
        cents += food.usual > 0 ? food.usual * amount : broken(amount);
        if (garnish && !nextTrip) cents += ON_THE_DAY;
      } else if (how === 'never') cents += broken(amount);
      else if (how === 'fresh') buy(day, amount);
    }
    if (at.length === 0) return cents;
    if (at.at(-1)! - at[0]! <= food.goods.span) return cents + simple(food, sumOf(grams));
    let best = Infinity;
    for (const shop of shops) {
      const found = bestThrough(food.units[shop]!, food.goods, { at, grams });
      if (found && found.cost < best) best = found.cost;
    }
    return cents + (best === Infinity ? broken(sumOf(grams)) : best);
  }

  return {
    /** For a food of which only the sum matters. */
    simple(food: Food, amount: number): number {
      room = missing = 0;
      return simple(food, amount);
    },
    full(food: Food, places: readonly Place[], amounts: ArrayLike<number>): number {
      room = missing = 0;
      return full(food, places, amounts);
    },
    room: (): number => room,
    missing: (): number => missing,
  };
}
const sumOf = (all: readonly number[]): number => {
  let total = 0;
  for (const one of all) total += one;
  return total;
};
