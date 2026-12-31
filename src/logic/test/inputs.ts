// privacy: sample-data
// Invented households and inputs for buildWeek and eatOut.
import type { Person, WeekInput } from '../../domain/types.ts';
import { poolIngredients, poolRecipes } from './pool.ts';

export const WEEK_START = '2027-01-10';
const SHARES = { breakfast: 0.25, lunch: 0.3, dinner: 0.35, snack: 0.1 };

/** Protein is 14% of the energy unless given. */
export const person = (id: string, dailyKcal: number, more: Partial<Person> = {}): Person => ({
  id,
  dailyKcal,
  bufferKcal: 0,
  proteinMinG: Math.round((dailyKcal * 0.14) / 4),
  slotShares: SHARES,
  excludedLabels: [],
  excludedRecipes: [],
  avoids: [],
  usual: {},
  ...more,
});

export const weekInput = (seed: number, people: Person[], more: Partial<WeekInput> = {}): WeekInput => ({
  id: `week-${seed}`,
  weekStart: WEEK_START,
  shoppingDay: '2027-01-09',
  today: '2027-01-09',
  people,
  recipes: poolRecipes,
  ingredients: poolIngredients,
  open: [],
  stock: [],
  seed,
  freezerGrams: 1500,
  cookDays: 5,
  keep: { batches: [], meals: [] },
  recentRecipes: [],
  guests: [],
  timeLimits: {},
  ratings: {},
  ...more,
});
