// Nobody opens another pack for a few grams. Dishes that need a little more than full packs are cooked
// a little smaller, and the rest of the day makes up for it, so calories and list stay exact.
import type { Id, Ingredient, Keep, WeekPlan } from '../../domain/types.ts';
import { choosePacks, isLoose, packsTotal } from '../packs.ts';
import { allocate } from '../stock.ts';
import type { Kitchen } from './kitchen.ts';
import type { Checked, Judge } from './repair.ts';

/** A dish gets smaller by at most this part, all steps together. */
const SMALLER_BY = 0.15;
/** A pack of which more is used is worth opening. */
const HARDLY_USED = 0.35;
/** Part of a pack by which the whole list must shrink. */
const WORTH_IT = 0.3;
/** Grams to spare, so that rounding does not open the pack after all. */
const SPARE = 0.5;
const TRIES = 8;
/** Fresh goods first: their rest spoils. */
const FRESH_DAYS = 14;

interface Row {
  ingredient: Ingredient;
  /** Grams beyond the last full pack. */
  over: number;
  /** Grams of the pack that would not be opened. */
  pack: number;
}

/** Everything the packs on the list weigh, loose goods as they are needed. */
function shop(kitchen: Kitchen, plan: WeekPlan): { grams: number; rows: Row[] } {
  const { recipes, ingredients, stock, today, open, freezerGrams } = kitchen.input;
  const { needs } = allocate(plan, stock, recipes, ingredients, today, { open, freezerGrams });
  const rows: Row[] = [];
  let bought = 0;
  for (const { ingredientId, grams, usedGrams = grams } of needs) {
    const ingredient = ingredients.get(ingredientId)!;
    if (isLoose(ingredient)) {
      bought += grams;
      continue;
    }
    const packs = choosePacks(grams, ingredient.packs);
    const total = packsTotal(packs);
    bought += total;
    const pack = Math.min(...packs.map((one) => one.grams));
    const over = grams - (total - pack);
    // Single apples or onions are no packs. And if more is needed than is used, the pack is there
    // because an open one does not keep long enough; less food would not change that.
    const isPiece = pack <= (ingredient.gramsPerPiece ?? 0);
    const isForDate = grams > usedGrams + SPARE;
    if (over > 0 && over < grams - SPARE && over <= HARDLY_USED * pack && !isPiece && !isForDate)
      rows.push({ ingredient, over, pack });
  }
  return { grams: bought, rows };
}

/** The answer has not been checked for freshness; the caller does that once at the end. */
export function fitPacks(kitchen: Kitchen, judge: Judge, checked: Checked, keep: Keep): Checked {
  const { ingredients } = kitchen.input;
  const kept = new Set(keep.batches.map((batch) => batch.id));
  /** Dishes that have been made smaller, by the part that is left of them. */
  const smaller = new Map<Id, number>();
  const failed = new Set<Id>();
  let now = checked;
  let list = shop(kitchen, now.plan);

  for (let tries = 0; tries < TRIES; tries++) {
    const next = list.rows
      .filter(({ ingredient }) => !failed.has(ingredient.id))
      .map((row) => ({ row, plan: without(row) }))
      .filter(({ plan }) => plan !== null)
      .sort((a, b) => rank(b.row) - rank(a.row))[0];
    if (!next) break;
    const { batches, parts } = next.plan!;
    const plan = { ...now.plan, batches };
    const fixed = new Set([...smaller.keys(), ...parts.keys()]);
    const result = judge.portion(plan, {
      batches: [...keep.batches, ...batches.filter((batch) => fixed.has(batch.id))],
      meals: keep.meals,
    });
    const after = result.weight === 0 ? shop(kitchen, result.plan) : null;
    if (after && after.grams < list.grams - WORTH_IT * next.row.pack) {
      now = result;
      list = after;
      for (const [id, part] of parts) smaller.set(id, part);
    } else failed.add(next.row.ingredient.id);
  }
  return now;

  /** Meat and fish first, then what spoils, then the largest pack for the fewest grams. */
  function rank({ ingredient, over, pack }: Row): number {
    const kind = ingredient.rawAnimal ? 2 : ingredient.keepsDays.opened < FRESH_DAYS ? 1 : 0;
    return 10 * kind + 1 - over / pack;
  }

  /** The dishes with this food made smaller, so that the last pack is not needed; null if too much. */
  function without({ ingredient, over }: Row) {
    const uses = now.plan.batches.flatMap((batch) => {
      const dish = kept.has(batch.id) ? null : kitchen.dishOfBatch(batch);
      const grams = dish?.recipe.items
        .filter((item) => item.ingredientId === ingredient.id)
        .reduce(
          (sum, item) => sum + (item.grams * batch.scale) / ingredients.get(ingredient.id)!.edibleShare,
          0,
        );
      return grams ? [{ batch, grams }] : [];
    });
    const all = uses.reduce((sum, use) => sum + use.grams, 0);
    const part = 1 - (over + SPARE) / all;
    if (!(part > 1 - SMALLER_BY)) return null;
    const parts = new Map(uses.map(({ batch }) => [batch.id, part * (smaller.get(batch.id) ?? 1)]));
    if ([...parts.values()].some((one) => one < 1 - SMALLER_BY)) return null;
    const batches = now.plan.batches.map((batch) =>
      parts.has(batch.id) ? { ...batch, scale: batch.scale * part } : batch,
    );
    return { batches, parts };
  }
}
