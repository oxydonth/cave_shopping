import type {
  DateStr,
  Id,
  Ingredient,
  Keep,
  Person,
  Problem,
  Recipe,
  StockItem,
  WeekInput,
  WeekPlan,
} from '../domain/types.ts';
import { notBuilt } from './not-built.ts';

export interface ValidateOptions {
  /** The day the food is bought, if not the plan's `shoppingDay`; null = no trip, all must be at home. */
  tripDay?: DateStr | null;
  stock?: StockItem[];
  /** Without it there is no limit. */
  freezerGrams?: number;
  /** Fixed amounts, as for `setPortions`: problems that only they cause are warnings. */
  keep?: Keep;
  from?: DateStr;
  /** Adds the checks `overTime` and `cookDaysOver`. */
  timeLimits?: WeekInput['timeLimits'];
  cookDays?: number;
}

/** Checks a finished week with its own sums. */
export const validateWeek: (
  plan: WeekPlan,
  people: Person[],
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
  opts?: ValidateOptions,
) => Problem[] = () => notBuilt('validateWeek');

/** `badInput` for targets that cannot be planned with, `targetLow` for unusually low ones. */
export const checkPeople: (people: readonly Person[]) => Problem[] = () => notBuilt('checkPeople');
