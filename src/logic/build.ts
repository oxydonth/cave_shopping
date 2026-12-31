import type { Problem, WeekInput, WeekPlan } from '../domain/types.ts';
import { notBuilt } from './not-built.ts';

export type BuildResult =
  | { plan: WeekPlan }
  | {
      /** Why no week was found; exact limits if `proven`. */
      impossible: Problem[];
      /** False: the search ran out of attempts, and another seed may succeed. */
      proven: boolean;
      /** Always usable. */
      closest: WeekPlan;
      /** Those of `closest`, every relaxation included. */
      problems: Problem[];
    };

export const buildWeek: (input: WeekInput) => BuildResult = () => notBuilt('buildWeek');
