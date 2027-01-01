// What a week is said to miss although it could be met, over random weeks: fresh ones, ones with
// portions changed by hand, and broken ones.
import { describe, expect, it } from 'vitest';
import { rng } from '../../domain/random.ts';
import type { Problem, WeekPlan } from '../../domain/types.ts';
import { buildWeek } from '../../logic/build.ts';
import { randomInput } from '../../logic/test/households.ts';
import { runs } from '../../logic/test/random-week.ts';
import { checkWeek, setPortions } from '../model/logic.ts';
import { reachable } from './reachable.ts';

const key = ({ code, personId, date }: Problem) => `${code} ${personId} ${date}`;

describe('a target said to be within reach', { timeout: 120_000 }, () => {
  it('is met by a week that was found, and only then named', () => {
    let named = 0;
    for (let seed = 1; seed <= runs(40); seed++) {
      const random = rng(seed);
      const { people, recipes, ingredients, today, ...input } = randomInput(seed);
      const built = buildWeek({ people, recipes, ingredients, today, ...input });
      const fresh = 'plan' in built ? built.plan : built.closest;
      const changed: WeekPlan = {
        ...fresh,
        meals: fresh.meals.map((m) =>
          m.share !== undefined && random() < 0.3 ? { ...m, share: m.share * 0.6 } : m,
        ),
      };
      // A pot is gone and a dish is unknown: nothing to throw over.
      const broken: WeekPlan = {
        ...changed,
        batches: changed.batches
          .slice(1)
          .map((b, i) => (i === 0 ? { ...b, recipeId: 'from-a-newer-app' } : b)),
      };
      for (const plan of [fresh, changed, broken]) {
        const problems = checkWeek(plan, people, recipes, ingredients, { from: today });
        const met = reachable(plan, problems, people, recipes, ingredients, today);
        const found = setPortions(plan, people, recipes, ingredients, { from: today }).plan;
        const still = new Set(checkWeek(found, people, recipes, ingredients, { from: today }).map(key));
        for (const miss of met) expect(still, `seed ${seed}`).not.toContain(key(miss));
        named += met.length;
      }
    }
    expect(named).toBeGreaterThan(0);
  });
});
