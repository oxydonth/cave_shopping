// privacy: sample-data. The invented people of the fake port.
// A tick must feel immediate on a mid-range phone, which is some five times slower than the test
// computer: 60 rows on the list and 8 weeks of history.
import { describe, expect, it } from 'vitest';
import type { WeekPlan } from '../../domain/types.ts';
import { openMemorySync } from '../../sync/index.ts';
import { householdRows, peopleRows, planRows } from '../fake/rows.ts';
import '../list/routes.tsx';
import { addDays, createPortioner, weekStartOf } from '../model/logic.ts';
import { weekInput } from '../week/weekInput.ts';
import { createRealPort } from './port.ts';

const today = '2027-01-06';
const WEEKS = 8;
const ROWS = 60;

/** `plan` as the week `back` weeks before, with ids of its own. */
const earlier = (plan: WeekPlan, back: number): WeekPlan => {
  const id = (of: string) => `old-${back}-${of}`;
  const date = (of: string) => addDays(of, -7 * back);
  return {
    ...plan,
    id: id(plan.id),
    weekStart: date(plan.weekStart),
    shoppingDay: date(plan.shoppingDay),
    batches: plan.batches.map((b) => ({ ...b, id: id(b.id), cookDate: date(b.cookDate), cooked: true })),
    meals: plan.meals.map((m) => ({
      ...m,
      date: date(m.date),
      ...(m.batchId !== undefined && { batchId: id(m.batchId) }),
    })),
    guests: [],
  };
};

async function household() {
  const people = [...peopleRows(), ...householdRows()];
  const bare = createRealPort(openMemorySync({ me: 'person-a', signedIn: true, rows: people }), {
    today: () => today,
  });
  const input = weekInput(bare.getSnapshot(), today, weekStartOf(today, 6));
  const result = await bare.build(input, new AbortController().signal);
  const week = createPortioner(input.people, input.recipes, input.ingredients).solve(
    'plan' in result ? result.plan : result.closest,
  ).plan;
  const rows = [week, ...Array.from({ length: WEEKS }, (_, n) => earlier(week, n + 1))].flatMap((p) =>
    planRows(p),
  );
  const sync = openMemorySync({ me: 'person-a', signedIn: true, rows: [...people, ...rows] });
  const port = createRealPort(sync, { today: () => today });
  // Planned rows come from the week; written by hand up to the number asked for.
  await port.dispatch({ opId: 'first', kind: 'saveSettings', patch: {} });
  const planned = port.getSnapshot().list.length;
  const foods = [...port.getSnapshot().ingredients.values()].slice(0, Math.max(0, ROWS - planned));
  await port.dispatch({
    opId: 'by-hand',
    kind: 'saveItems',
    remove: [],
    add: foods.map((food) => ({
      id: `hand-${food.id}`,
      ingredientId: food.id,
      text: food.id,
      packs: [],
      chain: null,
      list: 'week' as const,
      checked: false,
      checkedPacks: null,
      finished: null,
      part: 1,
      neededGrams: null,
      source: 'manual' as const,
      weekPlanId: null,
    })),
  });
  return port;
}

const median = (times: number[]) => times.sort((a, b) => a - b)[Math.floor(times.length / 2)]!;

describe('a tick on a long list with a long history', () => {
  it('is shown and followed quickly', async () => {
    const port = await household();
    const s = port.getSnapshot();
    expect(s.list.length).toBeGreaterThanOrEqual(ROWS);
    expect(s.plans).toHaveLength(WEEKS + 1);

    const shown: number[] = [];
    const done: number[] = [];
    let start = 0;
    let first = true;
    // As React does: each notification is answered by taking the snapshot.
    port.subscribe(() => {
      port.getSnapshot();
      if (first) shown.push(performance.now() - start);
      first = false;
    });
    for (const [n, row] of s.list.slice(0, 15).entries()) {
      first = true;
      start = performance.now();
      await port.dispatch({ opId: `tick-${n}`, kind: 'checkItem', itemId: row.id, packs: row.packs });
      done.push(performance.now() - start);
    }
    console.log(
      `${s.list.length} rows, ${WEEKS} weeks: tick shown after ${median(shown).toFixed(1)} ms, ` +
        `followed after ${median(done).toFixed(1)} ms`,
    );
    // Generous: the test computer runs other tests beside this one.
    expect(median(shown)).toBeLessThan(100);
    expect(median(done)).toBeLessThan(250);
  });
});
