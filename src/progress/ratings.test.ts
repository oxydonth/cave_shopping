import { describe, expect, it } from 'vitest';
import type { Recipe } from '../domain/types.ts';
import { mayRate, planningScores, ratingScores } from './ratings.ts';
import type { StoredRating } from './ratings.ts';

const rate = (personId: string, recipeId: string, value: -1 | 0 | 1, ratedOn = '2031-01-01') => ({
  personId,
  recipeId,
  value,
  ratedOn,
});

const recipe = (id: string, rootId?: string): [string, Recipe] => [
  id,
  {
    id,
    title: { en: 'Soup', de: 'Suppe' },
    cuisine: 'other',
    slots: ['dinner'],
    items: [],
    steps: [],
    minutes: { active: 1, total: 1 },
    leftovers: { days: 0, freezable: false },
    cookEarly: false,
    ...(rootId ? { rootId } : {}),
  },
];
// an own recipe edited twice, a cooked dish and a new one
const recipes = new Map([
  recipe('own'),
  recipe('own-2', 'own'),
  recipe('own-3', 'own'),
  recipe('soup'),
  recipe('new'),
]);
const cooked = new Set(['own', 'soup']);

describe('ratingScores', () => {
  it.each([
    [1, 1, 1],
    [1, 0, 0.25],
    [1, -1, -0.5],
    [0, 0, 0],
    [0, -1, -0.75],
    [-1, -1, -1],
  ] as const)('combines %i and %i to %f, in either order', (a, b, score) => {
    expect(ratingScores([rate('p1', 'soup', a), rate('p2', 'soup', b)])).toEqual({ soup: score });
    expect(ratingScores([rate('p2', 'soup', b), rate('p1', 'soup', a)])).toEqual({ soup: score });
  });

  it('halves a single rating and returns nothing without one', () => {
    expect(ratingScores([rate('p1', 'soup', -1)])).toEqual({ soup: -0.5 });
    expect(ratingScores([rate('p1', 'soup', 1)])).toEqual({ soup: 0.5 });
    expect(ratingScores([])).toEqual({});
  });
});

describe('planningScores', () => {
  it('favours a new dish and leaves a cooked unrated one alone', () => {
    expect(planningScores([], recipes, cooked)).toEqual({ new: 0.3 });
  });

  it('keeps the rating of an own recipe for its new versions', () => {
    const ratings = [rate('p1', 'own', -1)];
    expect(planningScores(ratings, recipes, cooked)).toEqual({ own: -0.5, new: 0.3 });
    // written from an old version, it counts for the root; the newest of a person wins
    const later = [rate('p1', 'own-3', 1, '2031-03-01'), rate('p1', 'own', -1, '2031-01-01')];
    expect(planningScores(later, recipes, cooked)).toEqual({ own: 0.5, new: 0.3 });
  });

  it('gives no bonus to a rated dish', () => {
    expect(planningScores([rate('p1', 'new', 0)], recipes, cooked)).toEqual({ new: 0 });
  });
});

describe('mayRate', () => {
  const ask = (today: string, ratings: StoredRating[] = [], id = 'own-3', who = 'p1') =>
    mayRate(id, '2031-03-10', recipes, ratings, who, today);

  it('asks on the day of cooking and until day 3', () => {
    expect(ask('2031-03-09')).toBe(false);
    expect(ask('2031-03-10')).toBe(true);
    expect(ask('2031-03-13')).toBe(true);
    expect(ask('2031-03-14')).toBe(false);
  });

  it('asks again after 8 weeks at the earliest, also for a new version', () => {
    const on = (ratedOn: string) => [rate('p1', 'own', 1, ratedOn)];
    expect(ask('2031-03-10', on('2031-01-13'))).toBe(true); // 56 days
    expect(ask('2031-03-10', on('2031-01-14'))).toBe(false);
  });

  it('looks only at the own rating', () => {
    expect(ask('2031-03-10', [rate('p2', 'own', 1, '2031-03-09')])).toBe(true);
    expect(ask('2031-03-10', [rate('p1', 'soup', 1, '2031-03-09')])).toBe(true);
  });
});
