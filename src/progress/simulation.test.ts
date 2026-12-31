// privacy: sample-data
import { expect, it } from 'vitest';
import { first } from './series.testdata.ts';
import { DAYS, halfYear, simulate, TIMEOUT } from './simulation.testdata.ts';

simulate('first', first);

it(
  'would fail with a rule that compares the averages of two weeks',
  () => {
    let wrong = 0;
    for (let i = 0; i < 60; i++) {
      const { series } = halfYear(first, { goal: 'hold', rate: 0 }, i);
      for (let day = 14; day <= DAYS; day += 7) {
        const mean = (to: number) => {
          const w = series.filter((p) => p.day < to && p.day >= to - 7);
          return w.reduce((sum, p) => sum + p.kg, 0) / w.length;
        };
        if (Math.abs(mean(day) / mean(day - 7) - 1) > 0.001) {
          wrong++;
          break;
        }
      }
    }
    expect(wrong / 60).toBeGreaterThan(0.5);
  },
  TIMEOUT,
);
