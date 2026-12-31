// privacy: sample-data
// Invented people and weights for the tests.
import { addDays } from '../domain/dates.ts';
import type { Person, WeightEntry } from '../domain/types.ts';
import type { AdviceContext, Goal } from './advice.ts';
import type { Reading } from './series.testdata.ts';

export const START = '2031-01-06'; // a Monday
export const at = (day: number) => addDays(START, day);

export const person = (dailyKcal = 2300, id = 'p1'): Person => ({
  id,
  dailyKcal,
  proteinMinG: 80,
  bufferKcal: 100,
  slotShares: { breakfast: 0.25, lunch: 0.35, dinner: 0.3, snack: 0.1 },
  excludedLabels: [],
  excludedRecipes: [],
  avoids: [],
  usual: {},
});

export const entries = (series: readonly Reading[], personId = 'p1'): WeightEntry[] =>
  series.map((p) => ({ personId, date: at(p.day), kg: p.kg }));

/** Suggestions on, everything settled a month before the series begins. */
export const context = (goal: Goal, heightCm: number | null = 175, dailyKcal = 2300): AdviceContext => ({
  on: true,
  goals: [{ date: at(-40), goal }],
  heightCm,
  restartOn: null,
  notes: [{ date: at(-40), dailyKcal, bufferKcal: 100, answer: 'seen' }],
  offPlanShare: 0.1,
  declinedOn: null,
  hiddenUntil: {},
  checkedKg: null,
  checkedOn: null,
});
