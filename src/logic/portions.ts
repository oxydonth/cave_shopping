import type { DateStr, Id, Ingredient, Keep, Person, Problem, Recipe, WeekPlan } from '../domain/types.ts';
import { notBuilt } from './not-built.ts';

export interface PortionOptions {
  /** `scale: 0` or a missing `share` is still to be chosen, everything else in here is fixed. */
  keep?: Keep;
  /** Everything before this day is fixed. */
  from?: DateStr;
}
export interface Portioned {
  plan: WeekPlan;
  /** Everything `validateWeek` checks except freshness, which needs the stock. */
  problems: Problem[];
}
export interface Portioner {
  solve(plan: WeekPlan, opts?: PortionOptions): Portioned;
}

/** For many weeks with the same people: recipes are prepared once. */
export const createPortioner: (
  people: Person[],
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
) => Portioner = () => notBuilt('createPortioner');

/** Chooses scales, shares and what each person goes without; never the dishes. */
export const setPortions: (
  plan: WeekPlan,
  people: Person[],
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
  opts?: PortionOptions,
) => Portioned = () => notBuilt('setPortions');
