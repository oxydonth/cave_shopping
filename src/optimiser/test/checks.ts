// privacy: sample-data
// What must be true of every week that the optimiser returns, checked without its own code.
import { addDays } from '../../domain/dates.ts';
import type {
  DateStr,
  Id,
  Ingredient,
  OptimiseInput,
  PlannedLine,
  ShopOption,
  StockItem,
  WeekPlan,
} from '../../domain/types.ts';
import { itemsForBatch, mealKey } from '../../logic/nutrition.ts';
import { potOf } from '../../logic/pot.ts';
import { allocate, stockAfterCooking } from '../../logic/stock.ts';
import { simpleCheck } from '../../logic/test/simple-check.ts';
import { validateWeek } from '../../logic/validate.ts';

const sumOf = (all: readonly number[]): number => all.reduce((sum, one) => sum + one, 0);
const isLoose = ({ packs }: Ingredient) => packs.length === 0 || packs[0]!.label === 'lose';
/** Room in the freezer, after the table in WP-4. */
const roomOf = ({ id, aisle, labels }: Ingredient, grams: number) => {
  if (aisle === 'bakery' || /^(parsley|coriander-leaf|dill|mint|chives|basil)$/.test(id)) return 3 * grams;
  return aisle === 'frozen' && !labels.includes('fish') && !labels.includes('meat') ? 1.5 * grams : grams;
};
const weightOf = (line: PlannedLine) => sumOf(line.packs.map((pack) => pack.grams * pack.count));
/** The day of the trip, never in the past. */
export const tripOf = ({ tripDay, today }: OptimiseInput): DateStr =>
  tripDay !== null && tripDay > today ? tripDay : today;

/** Calories, portions, freshness, avoided food and everything else about the week itself. */
export function wrongRules(input: OptimiseInput, { plan }: ShopOption): string[] {
  const { people, recipes, ingredients, keep } = input;
  const trip = tripOf(input);
  const found = validateWeek({ ...plan, shoppingDay: trip }, people, recipes, ingredients, {
    ...input,
    stock: input.stock.filter((item) => item.level !== 'low'),
    tripDay: input.tripDay === null ? null : trip,
    from: input.today > input.weekStart ? input.today : input.weekStart,
  })
    .filter((problem) => problem.severity === 'error')
    .map((problem) => JSON.stringify(problem));
  const isPlain =
    plan.meals.every((meal) => meal.kind === 'batch') &&
    plan.batches.every((batch) => !batch.swaps) &&
    people.every((person) => Object.keys(person.usual).length === 0);
  if (isPlain) found.push(...simpleCheck(plan, people, recipes, ingredients));
  // Avoided in every form: in no pot, and on no plate.
  for (const meal of plan.meals) {
    const person = people.find((one) => one.id === meal.personId)!;
    const batch = plan.batches.find((one) => one.id === meal.batchId);
    for (const row of batch ? potOf(recipes, batch)!.items : [])
      for (const { what, when } of person.avoids) {
        const food = ingredients.get(row.ingredientId)!;
        const isIt = 'family' in what ? what.family === food.family : what.ingredientId === food.id;
        const isSo = when === 'always' || (when === 'raw') === !!row.raw;
        if (isIt && isSo && !(row.plate && meal.without?.includes(food.id)))
          found.push(`${mealKey(meal)} has ${food.id}`);
      }
  }
  for (const kept of keep.meals) {
    const same = plan.meals.find((meal) => mealKey(meal) === mealKey(kept));
    if (!same || same.kind !== kept.kind || (kept.batchId && same.batchId !== kept.batchId))
      found.push(`kept meal changed: ${mealKey(kept)}`);
  }
  for (const kept of keep.batches)
    if (kept.scale > 0 && !plan.batches.some((batch) => batch.id === kept.id && batch.scale === kept.scale))
      found.push(`kept dish changed: ${kept.id}`);
  return found;
}

/** The till: whole packs at prices that hold on that day. */
export function wrongMoney(input: OptimiseInput, option: ShopOption): string[] {
  const wrong: string[] = [];
  const trip = tripOf(input);
  const say = (line: PlannedLine, text: string) => wrong.push(`${line.id}: ${text}`);
  for (const line of option.lines) {
    if (!option.chains.includes(line.chain)) say(line, 'another shop');
    if (input.notSold.some((one) => one.chain === line.chain && one.ingredientId === line.ingredientId))
      say(line, 'not sold there');
    if (weightOf(line) < line.neededGrams - 0.01) say(line, 'not enough');
    const packs = new Map<number, number>();
    let cents = 0;
    let estimated = 0;
    for (const { quote, times } of line.buys) {
      if (quote.chain !== line.chain || quote.ingredientId !== line.ingredientId) say(line, 'wrong quote');
      if (!input.quotes.some((one) => JSON.stringify(one) === JSON.stringify(quote)))
        say(line, 'no such price');
      const offer = input.offers.find((one) => one.id === quote.offerId);
      if (quote.basis === 'offer' && (!offer || trip < offer.validFrom || trip > offer.validTo))
        say(line, 'offer of another day');
      if (quote.basis === 'offer' && input.useUsualPrices) say(line, 'an offer');
      const paid = quote.priceCents * times;
      cents += paid;
      if (quote.basis === 'estimate' || offer?.validToAssumed) estimated += paid;
      if (quote.loose) continue;
      if (!Number.isInteger(times) || times < 1) say(line, `${times} times`);
      packs.set(quote.packGrams, (packs.get(quote.packGrams) ?? 0) + times * quote.packCount);
    }
    if (!line.buys.some(({ quote }) => quote.loose))
      for (const { grams, count } of line.packs)
        if (packs.get(grams) !== count) say(line, `${count} packs of ${grams}`);
    // Goods by weight are rounded to a cent.
    if (!Number.isInteger(line.cents) || Math.abs(cents - line.cents) > 1)
      say(line, `${line.cents} for ${cents}`);
    if (Math.abs(estimated - line.estimatedCents) > 1) say(line, `${line.estimatedCents} estimated`);
  }
  if (sumOf(option.lines.map((line) => line.cents)) !== option.tillCents) wrong.push('till');
  if (new Set(option.lines.map((line) => line.ingredientId)).size !== option.lines.length)
    wrong.push('twice');
  return wrong;
}

/** Buys exactly what the option says, freezes what is marked and cooks day by day. Says what is missing. */
export function wrongBasket(input: OptimiseInput, option: ShopOption): string[] {
  const { recipes, ingredients, freezerGrams } = input;
  const trip = tripOf(input);
  const wrong: string[] = [];
  const plan: WeekPlan = structuredClone({ ...option.plan, shoppingDay: trip });
  const open = structuredClone(input.open);
  let n = 0;
  const item = (id: Id, grams: number, until: DateStr): StockItem => ({
    id: `bought-${n++}`,
    ingredientId: id,
    grams,
    opened: false,
    useBy: until,
    place: ingredients.get(id)!.aisle === 'frozen' ? 'freezer' : 'fridge',
    level: 'exact',
  });
  let room = freezerGrams;
  let stock: StockItem[] = input.stock.filter((one) => one.level !== 'low').map((one) => ({ ...one }));
  const gramsOf = (all: StockItem[], id: Id) =>
    sumOf(all.filter((one) => one.ingredientId === id).map((one) => one.grams));
  /** Puts into the freezer what is marked for it on a day, which opens the pack. */
  const freezeMarked = (today: DateStr, isMeant: (one: StockItem) => boolean): void => {
    const opts = { open, freezerGrams: Math.max(0, room) };
    const { needs, uses } = allocate(plan, stock, recipes, ingredients, today, opts);
    if (today === trip)
      for (const need of needs) if (!need.refill) wrong.push(`to buy: ${need.ingredientId} ${need.grams}`);
    for (const use of uses) {
      const from = stock.find((one) => one.id === use.stockId)!;
      if (!use.freeze || !isMeant(from)) continue;
      const food = ingredients.get(use.ingredientId)!;
      from.grams -= use.grams;
      if (!from.opened && !isLoose(food)) {
        const until = addDays(today, food.keepsDays.opened);
        from.opened = true;
        if (from.useBy === null || until < from.useBy) from.useBy = until;
      }
      room -= roomOf(food, use.grams);
      stock.push({
        ...from,
        id: `frozen-${n++}`,
        grams: use.grams,
        place: 'freezer',
        useBy: addDays(today, food.keepsDays.frozen!),
      });
    }
  };
  /** Cooks on the planned day with food that is still good, and counts what was really taken. */
  const cook = (batch: WeekPlan['batches'][number]): void => {
    const today = batch.cookDate;
    const good = stock.filter((one) => one.grams > 1e-6 && (one.useBy === null || one.useBy >= today));
    const after = stockAfterCooking(plan, batch.id, good, recipes, ingredients, today, { open });
    const wanted = new Map<Id, number>();
    for (const one of itemsForBatch(plan, batch.id, recipes, ingredients)) {
      const grams = one.grams / ingredients.get(one.ingredientId)!.edibleShare;
      wanted.set(one.ingredientId, (wanted.get(one.ingredientId) ?? 0) + grams);
    }
    for (const [id, grams] of wanted) {
      const used = gramsOf(good, id) - gramsOf(after, id);
      if (Math.abs(used - grams) > 0.05) wrong.push(`${today} ${id}: ${used} of ${grams} g`);
    }
    batch.cooked = true;
    stock = after;
  };
  const inTurn = [...plan.batches]
    .filter((batch) => !batch.cooked)
    .sort((a, b) => (a.cookDate < b.cookDate ? -1 : 1));
  // Until the trip there is what is at home. What would not last that long goes into the freezer today.
  if (trip > input.today) {
    freezeMarked(input.today, (one) => one.useBy !== null && one.useBy < trip);
    for (const batch of inTurn) if (batch.cookDate >= input.today && batch.cookDate < trip) cook(batch);
  }

  const carried = new Map((input.carried ?? []).map((need) => [need.ingredientId, need.grams]));
  for (const line of option.lines) {
    const food = ingredients.get(line.ingredientId)!;
    const until = addDays(trip, food.keepsDays.closed);
    if (food.aisle === 'frozen') room -= roomOf(food, weightOf(line));
    const taken = carried.get(food.id) ?? 0;
    const packs = line.packs.flatMap(({ grams, count }) => Array.from({ length: count }, () => grams));
    const sizes = isLoose(food) ? [sumOf(packs)] : packs;
    sizes.forEach((grams, at) => stock.push(item(food.id, grams - (at === 0 ? taken : 0), until)));
  }
  // What is on the other list: agreed, or a refill that nothing depends on.
  for (const need of option.stockUp)
    stock.push(
      item(
        need.ingredientId,
        need.grams,
        addDays(trip, ingredients.get(need.ingredientId)!.keepsDays.closed),
      ),
    );

  freezeMarked(trip, (one) => one.useBy !== null);
  if (room < -1e-6) wrong.push(`freezer: ${-room} g too much`);
  if (option.freezerUsed > freezerGrams + 1e-6) wrong.push(`freezer: says ${option.freezerUsed}`);

  const later = option.later.map((need) => ({ ...need }));
  for (const batch of inTurn) {
    if (batch.cookDate < trip) continue;
    for (const need of later)
      if (need.firstUse === batch.cookDate && need.grams > 0) {
        stock.push(item(need.ingredientId, need.grams, addDays(batch.cookDate, 30)));
        need.grams = 0;
      }
    cook(batch);
  }
  return wrong;
}
