import { expect, it } from 'vitest';
import { rng } from './random.ts';

it('is mulberry32: repeatable, in [0, 1), different per seed', () => {
  const take = (seed: number) => Array.from({ length: 1000 }, rng(seed));
  expect(take(1)).toEqual(take(1));
  expect(take(1)).not.toEqual(take(2));
  expect(take(7).every((x) => x >= 0 && x < 1)).toBe(true);
  expect(rng(0)()).toBeCloseTo(0.26642920868471265, 15);
});
