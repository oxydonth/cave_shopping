// Every constant of the calorie and list logic, in one place: the solver, the
// validator, the week builder and WP9's fast score must use the same numbers.
import type { Label, Person, Slot } from '../domain/types.ts';

/** In the order of a day; "before" and "after" within a day mean this order. */
export const SLOTS: readonly Slot[] = ['breakfast', 'lunch', 'snack', 'dinner'];
export const LABELS: readonly Label[] = [
  'pork',
  'alcohol',
  'meat',
  'fish',
  'nuts',
  'gluten',
  'lactose',
  'egg',
];

export const WEEK_DAYS = 7;
/** Scale 1 of a recipe is two servings. */
export const SERVINGS_AT_SCALE_1 = 2;

/** Parts of the planned target a day and a whole week may be off. */
export const DAY_TOLERANCE = 0.03;
export const WEEK_TOLERANCE = 0.01;

/** Servings one person gets of a dish. */
export const PORTION: Readonly<Record<Slot, { min: number; max: number }>> = {
  breakfast: { min: 0.5, max: 1.8 },
  lunch: { min: 0.5, max: 1.8 },
  dinner: { min: 0.5, max: 1.8 },
  snack: { min: 0.4, max: 2 },
};
/** Largest plate in grams of cooked weight, all groups together. */
export const PLATE_GRAMS: Readonly<Record<Slot, number>> = {
  breakfast: 600,
  lunch: 850,
  dinner: 850,
  snack: 400,
};

/** Largest part of a new batch that nobody is given. */
export const UNASSIGNED_MAX = 0.02;
/** Days a week one person may eat the same dish that is not a dinner. */
export const DAYS_PER_DISH = 4;
/** Times one person may eat from one batch. */
export const MEALS_PER_BATCH = 3;
/** Batches a week of a dish that is eaten as a dinner. */
export const DINNER_BATCHES = 1;
/** A dish does not fit if going without the avoided items removes more than this part of its calories. */
export const WITHOUT_MAX = 0.5;
/** Garnishes to buy on the day may carry at most this part of a dish's calories. */
export const BUY_ON_DAY_MAX = 0.5;

/** `dailyKcal` below this gives a warning, never a block. */
export const LOW_TARGET = 1200;
/** The buffer must stay below this part of `dailyKcal`. */
export const BUFFER_MAX = 0.5;

/** Days thawed food keeps, unless its `keepsDays.closed` is shorter. */
export const THAWED_DAYS = 2;

/** Room in the freezer in grams of compact food. Estimates, not measured. */
export const FREEZER_FACTOR = { breadAndHerbs: 3, frozenVegetables: 1.5, other: 1 } as const;

/** So little beside a limit is a rounding error. The solver stays well within it, the validator accepts it. */
export const ROUNDING = 1e-5;

/** Calories the planned meals of a day aim at; all tolerances and slot shares refer to it. */
export function plannedKcal(person: Pick<Person, 'dailyKcal' | 'bufferKcal'>): number {
  return person.dailyKcal - person.bufferKcal;
}
