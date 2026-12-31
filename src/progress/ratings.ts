// Dish ratings (WP-13, section 4). Scores are per dish: the root of a recipe, so
// a new version of an own recipe keeps its rating.
import { diffDays } from '../domain/dates.ts';
import type { DateStr, Id, Rating, Recipe } from '../domain/types.ts';

/** A rating as it is stored: `rated_on` decides when the question comes again. */
export interface StoredRating extends Rating {
  ratedOn: DateStr;
}

export const RATING = {
  lowerWeight: 0.75, // the unhappy person counts more
  higherWeight: 0.25,
  aloneWeight: 0.5,
  newBonus: 0.3,
  askDays: 3, // after cooking
  againDays: 56,
} as const;

export function ratingScores(ratings: readonly Rating[]): Record<Id, number> {
  const byDish = new Map<Id, Map<Id, number>>();
  for (const r of ratings) {
    let people = byDish.get(r.recipeId);
    if (!people) byDish.set(r.recipeId, (people = new Map()));
    people.set(r.personId, r.value);
  }
  return Object.fromEntries(
    [...byDish].map(([dish, people]) => {
      const values = [...people.values()];
      const score =
        values.length === 1
          ? RATING.aloneWeight * values[0]!
          : RATING.lowerWeight * Math.min(...values) + RATING.higherWeight * Math.max(...values);
      return [dish, score];
    }),
  );
}

const rootOf = (id: Id, recipes: ReadonlyMap<Id, Recipe>): Id => recipes.get(id)?.rootId ?? id;

/** The ratings with their dish as `recipeId`, the newest one last. */
function byRoot(ratings: readonly StoredRating[], recipes: ReadonlyMap<Id, Recipe>): StoredRating[] {
  return ratings
    .map((r) => ({ ...r, recipeId: rootOf(r.recipeId, recipes) }))
    .sort((a, b) => (a.ratedOn < b.ratedOn ? -1 : a.ratedOn > b.ratedOn ? 1 : 0));
}

/**
 * The scores for planning: the ratings, and a bonus for dishes never cooked and
 * not rated. `cookedEver` holds roots. A preference for buildWeek, never a rule.
 */
export function planningScores(
  ratings: readonly StoredRating[],
  recipes: ReadonlyMap<Id, Recipe>,
  cookedEver: ReadonlySet<Id>,
): Record<Id, number> {
  const scores = ratingScores(byRoot(ratings, recipes));
  for (const id of recipes.keys()) {
    const dish = rootOf(id, recipes);
    if (!cookedEver.has(dish) && !Object.hasOwn(scores, dish)) scores[dish] = RATING.newBonus;
  }
  return scores;
}

/**
 * Whether to ask this person about a dish cooked on `date`: on that day and the
 * three after, and only if their own rating is at least 8 weeks old.
 */
export function mayRate(
  recipeId: Id,
  date: DateStr,
  recipes: ReadonlyMap<Id, Recipe>,
  ratings: readonly StoredRating[],
  personId: Id,
  today: DateStr,
): boolean {
  const age = diffDays(date, today);
  if (age < 0 || age > RATING.askDays) return false;
  const dish = rootOf(recipeId, recipes);
  return !byRoot(ratings, recipes).some(
    (r) => r.personId === personId && r.recipeId === dish && diffDays(r.ratedOn, today) < RATING.againDays,
  );
}
