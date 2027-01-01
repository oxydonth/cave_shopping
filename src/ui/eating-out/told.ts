// What an answer of `eatOut` does, in plain sentences: what happens to the dish, to the food at
// home, to the list and to the days.
import type { DateStr, Id, Meal, WeekPlan } from '../../domain/types.ts';
import { formatDate, formatWeight } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import {
  addDays,
  isKnown,
  needs,
  nutrition,
  potOf,
  type EatOutContext,
  type EatOutOption,
} from '../model/logic.ts';
import { dishTitle } from '../model/names.ts';
import type { Snapshot } from '../port.ts';
import { problemText } from '../week/index.ts';
import { foodName, inSentence } from '../week/names.ts';
import type { Done } from './meals.ts';

const weekday = (date: DateStr) => formatDate(date, 'weekday');

/** One sentence about the dish that lost the most, and one for each meal left without a dish. */
export function told(s: Snapshot, done: Done, option: EatOutOption): string {
  const open = option.problems.filter((p) => p.code === 'missingMeal').map((p) => problemText(p, s));
  return [happened(s, done, option), ...new Set(open)].join(' ');
}

const at = (m: Meal) => `${m.date}|${m.slot}|${m.personId}`;
/** Smaller differences of a scale or a share are rounding. */
const ROUNDING = 0.001;

/** How much of a dish is eaten, in shares of the pot; a guest who stays adds the same to both sides. */
const eaten = (plan: WeekPlan, batchId: Id) =>
  plan.meals.reduce((sum, m) => sum + (m.batchId === batchId ? (m.share ?? 0) : 0), 0) +
  plan.guests.reduce((sum, g) => sum + (g.batchId === batchId ? 1 : 0), 0);

/**
 * Says how the dish that lost the most differs between the two plans, and nothing that they do
 * not show: what may still change is decided by `eatOut`, not here.
 */
function happened(s: Snapshot, { before, request }: Done, option: EatOutOption): string {
  const { who, date, slots, as } = request;
  const lost = before.meals.filter(
    (m) => m.kind === 'batch' && m.date === date && who.includes(m.personId) && slots.includes(m.slot),
  );
  const [main] = before.batches
    .flatMap((batch) => {
      const recipe = s.recipes.get(batch.recipeId);
      const share = lost.reduce((sum, m) => sum + (m.batchId === batch.id ? (m.share ?? 0) : 0), 0);
      // Of an unknown dish, or one with an unknown food, nobody here knows the calories.
      if (!recipe || !share || !isKnown(s, batch)) return [];
      return [
        { batch, recipe, kcal: share * nutrition(potOf(s.recipes, batch)!, batch.scale, s.ingredients).kcal },
      ];
    })
    .sort((a, b) => b.kcal - a.kcal);
  if (!main) return t(as === 'eatenOut' ? 'ui.eatingOut.noted' : 'ui.eatingOut.skipped');

  const { batch, recipe } = main;
  const dish = dishTitle(recipe);
  const after = option.plan.batches.find((b) => b.id === batch.id);
  if (!after) return t(option.freeze?.length ? 'ui.eatingOut.freezeFood' : 'ui.eatingOut.dropped', { dish });

  const had = before.meals.filter((m) => m.batchId === batch.id);
  const has = option.plan.meals.filter((m) => m.batchId === batch.id);
  const [wasAt, isAt] = [new Set(had.map(at)), new Set(has.map(at))];
  const gained = has.filter((m) => !wasAt.has(at(m))).sort((a, b) => a.date.localeCompare(b.date));
  const missing = had.filter((m) => !isAt.has(at(m))).length;
  const isSmaller = after.scale < batch.scale - ROUNDING;
  if (after.cookDate !== batch.cookDate) {
    const day = weekday(after.cookDate);
    // Only the meals out are gone: the same dish for fewer meals, not a dish in another's place.
    if (!gained.length && isSmaller) return t('ui.eatingOut.smallerOn', { dish, day });
    return t('ui.eatingOut.moves', { dish, day });
  }
  if (gained[0]) return t('ui.eatingOut.spare', { dish, day: weekday(gained[0].date) });
  if (isSmaller) return t('ui.eatingOut.smaller', { dish });
  // As much is cooked as before.
  if (eaten(option.plan, batch.id) >= eaten(before, batch.id) - ROUNDING)
    return t('ui.eatingOut.sameAmount', { dish });
  if (option.portions?.some((one) => one.batchId === batch.id && one.freeze))
    return t('ui.eatingOut.freezePortion', { dish });
  return tn('ui.eatingOut.leftOver', Math.max(1, missing), { dish });
}

/** Not a comma: names such as "potatoes, floury" have their own. */
const BETWEEN = '; ';
/** Food that lasts longer than this needs no date. */
const SOON_DAYS = 14;
const MOST = 4;

/** Said with the dish, or about the choice of dishes, which a meal out does not change. */
const NOT_OFF: readonly string[] = ['missingMeal', 'repeated', 'cookDaysOver'];

const few = (lines: string[]): string[] =>
  lines.length > MOST
    ? [...lines.slice(0, MOST - 1), tn('ui.eatingOut.more', lines.length - MOST + 1)]
    : lines;

/** The meals whose guests are not cooked for any more. */
export const unfed = ({ before }: Done, option: EatOutOption) =>
  before.guests.filter((g) => !option.plan.guests.some((h) => h.date === g.date && h.slot === g.slot));

/** Dishes that take the place of others, and guests who are not fed any more. */
function otherDishes(s: Snapshot, done: Done, option: EatOutOption): string[] {
  const { before } = done;
  const dishes = (plan: WeekPlan) => {
    const recipeOf = new Map(plan.batches.map((batch) => [batch.id, batch.recipeId]));
    return new Map(
      plan.meals.flatMap((m) => {
        const recipe = m.kind === 'batch' ? s.recipes.get(recipeOf.get(m.batchId!) ?? '') : undefined;
        return recipe ? [[at(m), dishTitle(recipe)] as const] : [];
      }),
    );
  };
  const [was, is] = [dishes(before), dishes(option.plan)];
  const replaced = [...is.keys()].sort().flatMap((key) => {
    const [old, dish] = [was.get(key), is.get(key)!];
    if (!old || old === dish) return [];
    return t('ui.eatingOut.instead', { day: weekday(key.split('|')[0]!), dish, old });
  });
  const guests = unfed(done, option).map((g) => t('ui.eatingOut.noGuests', { day: weekday(g.date) }));
  // All of them: a dish that gives way is not one to hide.
  return [...new Set(replaced), ...new Set(guests)];
}

/**
 * What becomes of the food, which other dishes and guests are hit, what changes on the list, and what
 * is off afterwards. `now` is the kitchen as it stands: things may have been bought since.
 */
export function effects(
  s: Snapshot,
  today: DateStr,
  done: Done,
  option: EatOutOption,
  now: EatOutContext,
): string[] {
  const ingredientOf = new Map(done.context.stock.map((item) => [item.id, item.ingredientId]));
  const name = (ingredientId: Id) => inSentence(foodName(s.ingredients, ingredientId));
  const amount = (ingredientId: Id, grams: number) => `${formatWeight(grams)} ${name(ingredientId)}`;

  const frozen = new Map<Id, number>();
  for (const { stockId, grams } of option.freeze ?? []) {
    const id = ingredientOf.get(stockId)!;
    frozen.set(id, (frozen.get(id) ?? 0) + grams);
  }

  const portions = (option.portions ?? []).flatMap((spare) => {
    const batch = done.before.batches.find((b) => b.id === spare.batchId);
    const recipe = batch && s.recipes.get(batch.recipeId);
    if (!recipe) return [];
    const said = { dish: dishTitle(recipe), amount: formatWeight(spare.grams), day: weekday(spare.useBy) };
    return t(spare.freeze ? 'ui.eatingOut.portionFreeze' : 'ui.eatingOut.portionEat', said);
  });

  const unused = new Map<Id, { grams: number; useBy: DateStr }>();
  for (const { stockId, grams, useBy } of option.unused ?? []) {
    if (useBy === null || useBy >= addDays(today, SOON_DAYS)) continue;
    const id = ingredientOf.get(stockId)!;
    const had = unused.get(id);
    unused.set(id, {
      grams: (had?.grams ?? 0) + grams,
      useBy: had && had.useBy < useBy ? had.useBy : useBy,
    });
  }
  const atHome = few(
    [...unused]
      .sort(([, a], [, b]) => a.useBy.localeCompare(b.useBy))
      .map(([id, { grams, useBy }]) =>
        t('ui.eatingOut.until', {
          food: amount(id, grams),
          day: useBy < addDays(today, 7) ? weekday(useBy) : formatDate(useBy, 'day'),
        }),
      ),
  );

  const { stock, open, freezerGrams } = now;
  const wanted = (plan: WeekPlan) =>
    needs(plan, stock, s.recipes, s.ingredients, today, { open, freezerGrams })
      .filter((need) => !need.refill)
      .map((need) => need.ingredientId);
  const [was, is] = [new Set(wanted(done.before)), new Set(wanted(option.plan))];
  // Once all on the week's list is in the trolley, nothing is left that one could not buy.
  const rows = s.list.filter((row) => row.weekPlanId === done.before.id);
  const shopped = rows.length > 0 && rows.every((row) => row.checked || row.finished);
  const gone = shopped ? [] : [...was].filter((id) => !is.has(id));
  const added = [...is].filter((id) => !was.has(id));
  const named = (ids: Id[]) => few(ids.map(name)).join(BETWEEN);

  const off = option.problems.filter((p) => !NOT_OFF.includes(p.code)).map((p) => problemText(p, s));

  return [
    ...(frozen.size
      ? [t('ui.eatingOut.freezeToday', { food: [...frozen].map(([id, g]) => amount(id, g)).join(BETWEEN) })]
      : []),
    ...portions,
    ...otherDishes(s, done, option),
    ...(atHome.length ? [t('ui.eatingOut.atHome', { food: atHome.join(BETWEEN) })] : []),
    ...(gone.length ? [t('ui.eatingOut.notToBuy', { food: named(gone) })] : []),
    ...(added.length ? [t('ui.eatingOut.alsoBuy', { food: named(added) })] : []),
    ...few([...new Set(off)]),
  ];
}
