// privacy: sample-data
import { describe, expect, it } from 'vitest';
import { rng } from '../domain/random.ts';
import { buildWeek } from '../logic/build.ts';
import { createJudge } from './exact.ts';
import { createModel, createState, patternOf } from './model.ts';
import { search } from './search.ts';
import { invented } from './test/data.ts';
import { openWorld } from './world.ts';

describe('the exact check', () => {
  it('refuses the same weeks as `validateWeek`, also if only food goes off', () => {
    const count = { good: 0, calories: 0, freshness: 0 };
    for (const seed of [9601, 9602, 9603, 9604]) {
      const { input } = invented(seed, { shops: 1, home: 0.3 });
      const world = openWorld({ ...input, freezerGrams: seed % 2 ? 1500 : 20_000 });
      const built = buildWeek(world.week);
      if (!('plan' in built)) throw new Error(`No week for seed ${seed}`);
      const pattern = patternOf(world, built.plan);
      const state = createState(createModel(world, pattern), [0]);
      const random = rng(seed);
      const found = search(state, { evaluations: 3_000, random }).map((week) => week.chosen);
      const any = Array.from({ length: 20 }, () =>
        state.allowed.map((list) => list[Math.floor(random() * list.length)]!),
      );
      const judge = createJudge(world);
      for (const chosen of [...found.slice(0, 20), ...any]) {
        const { plan, errors } = judge.solve(pattern, chosen);
        const broken = judge.rules(plan);
        expect(errors.length > 0, `seed ${seed}, ${chosen.join()}`).toBe(broken.length > 0);
        if (broken.length === 0) count.good++;
        else if (broken.every(({ code }) => code === 'freezerFull' || code === 'notFresh')) count.freshness++;
        else count.calories++;
      }
    }
    for (const [what, times] of Object.entries(count)) expect(times, what).toBeGreaterThan(10);
  });
});
