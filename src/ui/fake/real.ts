// Scenario `real`: the built-in foods and recipes instead of the invented ones, with
// the same two invented people, nothing at home and `buildWeek` itself. Only in the
// test build, like all of this folder.
import type { WeekInput } from '../../domain/types.ts';
import { buildWeek } from '../../logic/build.ts';
import type { BuildResult } from '../contract.ts';
import { planWeek } from '../planner/client.ts';

export { ingredients } from '../../data/ingredients/index.ts';
export { recipes } from '../../data/recipes/index.ts';

/** In the app in the planner's worker; Node, where the component tests run, has none. */
export const build = (input: WeekInput, signal: AbortSignal): Promise<BuildResult> =>
  typeof Worker === 'undefined' ? Promise.resolve(buildWeek(input)) : planWeek(input, signal);
