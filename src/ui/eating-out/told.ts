// What an answer of `eatOut` does, in plain sentences: what happens to the dish, to the food at
// home, to the list and to the days.
import type { DateStr, Id } from '../../domain/types.ts';
import { formatDate, formatWeight } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { addDays, needs, nutrition, type EatOutOption } from '../model/logic.ts';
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

function happened(s: Snapshot, { before, request }: Done, option: EatOutOption): string {
  const { who, date, slots, as } = request;
  const lost = before.meals.filter(
    (m) => m.kind === 'batch' && m.date === date && who.includes(m.personId) && slots.includes(m.slot),
  );
  const [main] = before.batches
    .flatMap((batch) => {
      const recipe = s.recipes.get(batch.recipeId);
      const share = lost.reduce((sum, m) => sum + (m.batchId === batch.id ? (m.share ?? 0) : 0), 0);
      if (!recipe || !share) return [];
      return [{ batch, recipe, kcal: share * nutrition(recipe, batch.scale, s.ingredients).kcal }];
    })
    .sort((a, b) => b.kcal - a.kcal);
  if (!main) return t(as === 'eatenOut' ? 'ui.eatingOut.noted' : 'ui.eatingOut.skipped');

  const { batch, recipe } = main;
  const dish = dishTitle(recipe);
  const after = option.plan.batches.find((b) => b.id === batch.id);
  const portions = lost.filter((m) => m.batchId === batch.id).length;
  // A dish that the repair had to give up altogether.
  if (!after && !batch.cooked && option.move !== 'freeze') return t('ui.eatingOut.dropped', { dish });
  if (option.move === 'later') {
    if (after && !batch.cooked) return t('ui.eatingOut.moves', { dish, day: weekday(after.cookDate) });
    // The spare portion takes the place of another meal.
    const then = option.plan.meals.find(
      (m) =>
        m.batchId === batch.id &&
        !before.meals.some(
          (o) =>
            o.batchId === batch.id && o.date === m.date && o.slot === m.slot && o.personId === m.personId,
        ),
    );
    if (then) return t('ui.eatingOut.spare', { dish, day: weekday(then.date) });
  }
  if (option.move === 'freeze') {
    return t(batch.cooked ? 'ui.eatingOut.freezePortion' : 'ui.eatingOut.freezeFood', { dish });
  }
  if (option.move === 'smaller') {
    return after && after.cookDate !== batch.cookDate
      ? t('ui.eatingOut.smallerOn', { dish, day: weekday(after.cookDate) })
      : t('ui.eatingOut.smaller', { dish });
  }
  return batch.cooked ? tn('ui.eatingOut.leftOver', portions, { dish }) : t('ui.eatingOut.dropped', { dish });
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

/** What becomes of the food, what changes on the list, and what is off afterwards. */
export function effects(s: Snapshot, today: DateStr, done: Done, option: EatOutOption): string[] {
  const { stock, open, freezerGrams } = done.context;
  const ingredientOf = new Map(stock.map((item) => [item.id, item.ingredientId]));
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

  const wanted = (plan: Done['before']) =>
    needs(plan, stock, s.recipes, s.ingredients, today, { open, freezerGrams })
      .filter((need) => !need.refill)
      .map((need) => need.ingredientId);
  const [was, is] = [new Set(wanted(done.before)), new Set(wanted(option.plan))];
  const gone = [...was].filter((id) => !is.has(id));
  const added = [...is].filter((id) => !was.has(id));
  const named = (ids: Id[]) => few(ids.map(name)).join(BETWEEN);

  const off = option.problems.filter((p) => !NOT_OFF.includes(p.code)).map((p) => problemText(p, s));

  return [
    ...(frozen.size
      ? [t('ui.eatingOut.freezeToday', { food: [...frozen].map(([id, g]) => amount(id, g)).join(BETWEEN) })]
      : []),
    ...portions,
    ...(atHome.length ? [t('ui.eatingOut.atHome', { food: atHome.join(BETWEEN) })] : []),
    ...(gone.length ? [t('ui.eatingOut.notToBuy', { food: named(gone) })] : []),
    ...(added.length ? [t('ui.eatingOut.alsoBuy', { food: named(added) })] : []),
    ...few([...new Set(off)]),
  ];
}
