import { expect, it } from 'vitest';
import type { WeekPlan } from '../domain/types.ts';
import { eatOut } from './eatOut.ts';

it('says so while a function is missing', () => {
  expect(() => eatOut({} as WeekPlan, [], '2027-01-10', [], 'skipped', {}, {} as never)).toThrow(
    'eatOut is not built yet',
  );
});
