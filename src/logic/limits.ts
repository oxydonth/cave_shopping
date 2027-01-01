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

/**
 * Days from buying to the date printed on a fresh pack that is typed in: beyond `ask` the app asks
 * once whether the pack really says so, beyond `refuse` it does not take it. Our own estimates,
 * from no source, on the careful side: such food is sold chilled, in protective gas or vacuum.
 * The kind is told by how long the food keeps once bought (`keepsDays.closed`): the first row
 * that reaches it counts.
 */
export const PACK_DATE_DAYS = [
  { closed: 1, ask: 10, refuse: 24 }, // mince and fresh fish: from 25 days on never
  { closed: 2, ask: 12, refuse: 24 }, // poultry: the same
  { closed: 3, ask: 21, refuse: 90 }, // red meat in one piece: a vacuum pack keeps for weeks
  { closed: Infinity, ask: 28, refuse: 120 }, // cured, not smoked
] as const;
/** The same for the frozen aisle, whose date counts for the freezer. */
export const FROZEN_PACK_DATE_DAYS = { ask: 730, refuse: 1095 } as const;

/** Room in the freezer in grams of compact food. Estimates, not measured. */
export const FREEZER_FACTOR = { breadAndHerbs: 3, frozenVegetables: 1.5, other: 1 } as const;

/**
 * Numbers beyond these are mistakes and named as `badInput`. They are far from anything real; without
 * them an absurd one could keep the search for packs or pieces busy for ever.
 */
export const BOUNDS = {
  dailyKcal: { min: 100, max: 20_000 },
  /** Of one batch: at most 200 servings. */
  scale: { min: 0.001, max: 100 },
  guests: 100,
  /** One ingredient of a dish at scale 1. */
  rowGrams: 10_000,
  /** The smallest pack, saffron for example; 0 = none. */
  packGrams: 0.05,
  /** Packs of the largest size for one ingredient of a dish. */
  packs: 1000,
  /** Steps of whole pieces in one ingredient of a dish. */
  pieces: 1000,
  /** Days food keeps. */
  days: 36_500,
  /** Everything else that is counted or weighed. */
  amount: 1_000_000,
} as const;

/** So little beside a limit is a rounding error. The solver stays well within it, the validator accepts it. */
export const ROUNDING = 1e-5;
/** A share of a pot this small is none, and shares over a whole pot by less are the whole pot. */
export const SHARE_TOLERANCE = 1e-6;
/** Who gets less than this part of what was planned from a cooked pot gets clearly less, and is told.
 *  Our own estimate: a fifth less shows on the plate, and no rounding comes near it. */
export const CLEARLY_LESS = 0.8;

/** Calories the planned meals of a day aim at; all tolerances and slot shares refer to it. */
export function plannedKcal(person: Pick<Person, 'dailyKcal' | 'bufferKcal'>): number {
  return person.dailyKcal - person.bufferKcal;
}
