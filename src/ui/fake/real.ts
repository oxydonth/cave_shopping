// Scenario `real`: the built-in foods and recipes instead of the invented ones, with
// the same two invented people, nothing at home and the planner itself. Only in the
// test build, like all of this folder.
export { ingredients } from '../../data/ingredients/index.ts';
export { recipes } from '../../data/recipes/index.ts';
export { inWorker as build } from '../real/port.ts';
