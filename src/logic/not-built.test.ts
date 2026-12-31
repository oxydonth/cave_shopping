import { expect, it } from 'vitest';
import type { WeekInput, WeekPlan } from '../domain/types.ts';
import { buildWeek } from './build.ts';
import { eatOut } from './eatOut.ts';

it('says so while a function is missing', () => {
  expect(() => buildWeek({} as WeekInput)).toThrow('buildWeek is not built yet');
  expect(() => eatOut({} as WeekPlan, [], '2027-01-10', [], 'skipped', {}, {} as never)).toThrow(
    'eatOut is not built yet',
  );
});
