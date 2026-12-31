// Many random households: how many weeks are found, and that the others are answered usefully.
import { describe, expect, it } from 'vitest';
import type { Problem, WeekInput, WeekPlan } from '../domain/types.ts';
import { MAX_SOLVES, search } from './build.ts';
import { SETTINGS, randomInput, type Setting } from './test/households.ts';
import { isSmall } from './test/random-week.ts';
import { validateWeek } from './validate.ts';

const errors = (problems: readonly Problem[]) => problems.filter((problem) => problem.severity === 'error');
const codes = (problems: readonly Problem[]) => [...new Set(problems.map((problem) => problem.code))];
const check = (plan: WeekPlan, input: WeekInput) =>
  validateWeek(plan, input.people, input.recipes, input.ingredients, input);

/** What no closest week may do, however little there is to choose from. */
const FORBIDDEN = ['avoided', 'excluded', 'notFresh', 'freezerFull', 'repeated', 'tooOld', 'beforeCooking'];

describe('random households', () => {
  /** Weeks that must be found, in %: three standard errors below what was measured. */
  const rows: [name: string, more: Setting, small: number, full: number][] = [
    ['nothing avoided', {}, 89, 93],
    ['3 avoided each', {}, 84, 90],
    ['8 avoided each', {}, 74, 82],
    ...Object.keys(SETTINGS)
      .slice(3)
      .map((name): [string, Setting, number, number] => [
        name,
        {},
        name.endsWith('egg') ? 85 : 95,
        name.endsWith('egg') ? 91 : 97,
      ]),
    ['nothing avoided', { freezerGrams: 0 }, 89, 91],
    ['8 avoided each', { freezerGrams: 0 }, 69, 76],
    ['eight pairs', { freezerGrams: 0 }, 95, 95],
    ['two usual breakfasts', { freezerGrams: 0 }, 95, 95],
    ['nothing avoided', { early: 2 }, 84, 87],
    ['eight pairs', { early: 2 }, 95, 96],
    ['nothing avoided', { early: 3 }, 80, 85],
  ];
  it.each(rows)(
    '%s %o: at least %d or, with all runs, %d percent are found',
    { timeout: 120_000 },
    (name, more, small, full) => {
      const settings = SETTINGS[name]!;
      const count = isSmall ? 40 : 200;
      let hits = 0;
      for (let seed = 1; seed <= count; seed++) {
        const input = randomInput(seed, { ...settings[seed % settings.length]!, ...more });
        const { result, solves } = search(input);
        expect(solves).toBeLessThanOrEqual(MAX_SOLVES);
        if ('plan' in result) {
          hits++;
          expect(errors(check(result.plan, input)), `seed ${seed}`).toEqual([]);
          continue;
        }
        const { closest, problems, impossible } = result;
        expect(problems).toEqual(check(closest, input));
        expect(impossible.length).toBeGreaterThan(0);
        for (const code of codes(errors(problems))) expect(FORBIDDEN, `seed ${seed}`).not.toContain(code);
      }
      expect((100 * hits) / count).toBeGreaterThanOrEqual(isSmall ? small : full);
    },
  );
});
