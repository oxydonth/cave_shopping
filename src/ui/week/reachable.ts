// Which misses of a week other amounts were found to avoid (WP-6, "Week").
import type { DateStr, Id, Ingredient, Person, Problem, Recipe, WeekPlan } from '../../domain/types.ts';
import { addDays, checkWeek, setPortions } from '../model/logic.ts';

const MISSES: readonly Problem['code'][] = ['dayOver', 'dayUnder', 'weekOver', 'weekUnder', 'proteinLow'];

const keyOf = ({ code, personId, date }: Problem) => `${code} ${personId} ${date}`;
const misses = (problems: Problem[]) => problems.filter((p) => MISSES.includes(p.code));

/**
 * Of the misses from today on, those that a week was really found to meet: the same dishes in
 * other amounts, which miss nothing that this week meets. The validator calls a miss an error
 * also where no amounts can help it, so that alone says nothing.
 */
export function reachable(
  plan: WeekPlan,
  problems: Problem[],
  people: Person[],
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
  today: DateStr,
): Problem[] {
  // An error could be helped by the week as the checker sees it; the rest is a fact, such as a
  // meal out.
  const said = misses(problems).filter(
    (p) => p.severity === 'error' && (p.date ?? addDays(plan.weekStart, 6)) >= today,
  );
  if (said.length === 0) return said;
  const check = (of: WeekPlan) => misses(checkWeek(of, people, recipes, ingredients, { from: today }));
  const had = new Set(check(plan).map(keyOf));
  const other = check(setPortions(plan, people, recipes, ingredients, { from: today }).plan);
  if (other.some((p) => !had.has(keyOf(p)))) return [];
  // Still missed, even if the checker now calls it a fact: not met.
  const left = new Set(other.map(keyOf));
  return said.filter((p) => !left.has(keyOf(p)));
}
