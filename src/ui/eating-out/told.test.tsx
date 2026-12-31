// privacy: sample-data
// The sentence after a meal out, over random weeks: whatever it claims, the two plans show.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../../data/ingredients/index.ts';
import { recipes } from '../../data/recipes/index.ts';
import { rng } from '../../domain/random.ts';
import type { Id, Slot, WeekPlan } from '../../domain/types.ts';
import { couple, dayAt, runningWeek } from '../../logic/test/outings.ts';
import { formatDate } from '../../i18n/format.ts';
import { eatOut, type EatOutOption } from '../model/logic.ts';
import { dishTitle } from '../model/names.ts';
import type { Snapshot } from '../port.ts';
import type { Done } from './meals.ts';
import { told } from './told.ts';

const PEOPLE: Id[] = ['person-a', 'person-b'];
const SLOTS: Slot[] = ['breakfast', 'lunch', 'snack', 'dinner'];
const snapshot = {
  recipes,
  ingredients,
  people: couple(),
  profiles: PEOPLE.map((personId) => ({ personId, displayName: personId })),
} as unknown as Snapshot;

/** Any meal out, weighted towards today and tomorrow, when dishes are half eaten or cooked. */
function answers(seed: number) {
  const random = rng(seed * 101);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const n = Math.floor(random() * 7);
  const today = dayAt(Math.max(-1, n - pick([0, 0, 1, 1, 2, 3])));
  const hasCooked = random() < 0.3;
  const bought = random() < 0.7;
  const who = pick([['person-a'], ['person-b'], PEOPLE, PEOPLE]);
  const slots = pick<Slot[]>([['dinner'], ['dinner'], ['lunch'], ['lunch'], SLOTS]);
  const { plan, ctx } = runningWeek(
    1 + (seed % 50),
    today,
    bought,
    {},
    (batch) => hasCooked && batch.cookDate === today,
  );
  const { options } = eatOut(plan, who, dayAt(n), slots, 'eatenOut', {}, ctx);
  const request = { who, date: dayAt(n), slots, as: 'eatenOut' as const, kcalAssumed: {} };
  return { done: { before: plan, request } as unknown as Done, options };
}

const meals = (plan: WeekPlan, batchId: Id) =>
  plan.meals.filter((m) => m.batchId === batchId).map((m) => `${m.date} ${m.slot} ${m.personId}`);

/** What the sentence says that is not so; nothing, if it is all true. */
function untrue(done: Done, option: EatOutOption, sentence: string): string | null {
  const batch = done.before.batches.find((b) => {
    const recipe = recipes.get(b.recipeId)!;
    return sentence.includes(dishTitle(recipe));
  });
  if (!batch) return sentence.startsWith('Noted') ? null : 'names no dish';
  const after = option.plan.batches.find((b) => b.id === batch.id);
  const gained = after
    ? meals(option.plan, batch.id).filter((m) => !meals(done.before, batch.id).includes(m))
    : [];
  const named = (date: string) => sentence.includes(formatDate(date, 'weekday'));
  const says = (words: string) => sentence.includes(words);
  if (says('is dropped')) return after ? 'still in the week' : null;
  if (says('freeze its food')) return after || !option.freeze?.length ? 'stays, or frees nothing' : null;
  if (!after) return 'has left the week';
  const smaller = after.scale < batch.scale;
  const moved = after.cookDate !== batch.cookDate;
  if (says('moves to')) return moved && named(after.cookDate) ? null : 'does not move there';
  if (says('cooked smaller, on')) return moved && smaller && named(after.cookDate) ? null : 'not so';
  if (moved) return 'moves, and that is not said';
  if (says('cooked smaller')) return smaller ? null : 'as much is cooked';
  if (says('is eaten on')) return gained.some((m) => named(m.slice(0, 10))) ? null : 'no meal there';
  if (gained.length || smaller) return 'more or less changes than said';
  const fewer = meals(option.plan, batch.id).length < meals(done.before, batch.id).length;
  if (says('left over')) return fewer ? null : 'nothing is left over';
  return says('stays as planned') ? null : 'unknown sentence';
}

describe('the sentence after a meal out', () => {
  it('claims only what the two plans show', () => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 200; seed++) {
      const { done, options } = answers(seed);
      for (const option of options) {
        const sentence = told(snapshot, done, option).split('. ')[0]!;
        const why = untrue(done, option, sentence);
        if (why) wrong.push(`case ${seed} ${option.move}: ${why}: ${sentence}`);
      }
    }
    expect(wrong.slice(0, 8), `${wrong.length} wrong`).toEqual([]);
  }, 60_000);

  it('says that a dish stays when the others eat all of it', () => {
    const { plan, ctx } = runningWeek(1, dayAt(0), false);
    const { date, slot, batchId } = plan.meals.find((m) => m.kind === 'batch' && m.slot === 'dinner')!;
    const request = { who: ['person-a'], date, slots: [slot], as: 'eatenOut' as const, kcalAssumed: {} };
    const [first] = eatOut(plan, request.who, date, request.slots, 'eatenOut', {}, ctx).options;
    const batch = plan.batches.find((b) => b.id === batchId)!;
    const own = plan.meals.filter((m) => m.batchId === batchId);
    const gone = own.find((m) => m.date === date && m.slot === slot && m.personId === 'person-a')!;
    const other = own.find((m) => m !== gone)!;
    // The same pot, and one of the others takes the whole portion of the meal out.
    const fed = plan.meals.flatMap((m) =>
      m === gone ? [] : [m === other ? { ...m, share: m.share! + gone.share! } : m],
    );
    const option = { ...first!, plan: { ...plan, batches: [batch], meals: fed } };
    const done = { before: plan, request } as unknown as Done;
    expect(told(snapshot, done, option)).toContain('stays as planned');
  });
});
