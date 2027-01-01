// privacy: sample-data. An invented person takes lactose-free products.
import { describe, expect, it } from 'vitest';
// The list is written as in the app.
import '../list/routes.tsx';
import type { ListItem, Write } from '../../domain/types.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { newId, type Snapshot } from '../port.ts';
import { affectedMeals } from './affected.ts';
import { consequences, gotLactoseFree, potsWith, takeOrdinary, tookOrdinary } from './ordinary.ts';

const VERSION = 'yoghurt-lactose-free';
const FOOD = 'yoghurt';
const B = 'person-b';

/** The household with its list written, as after any change. */
const open = async () => {
  const port = createFakePort('lactoseFree');
  await port.dispatch({ opId: newId(), kind: 'rows', puts: [] });
  return port;
};
const now = (port: FakePort) => port.getSnapshot();
const rowsOf = (port: FakePort, food: string) =>
  now(port).list.filter((r) => r.ingredientId === food && r.source === 'plan' && !r.finished);
const toBuy = (port: FakePort, food: string) => rowsOf(port, food).filter((r) => !r.checked);
const grams = (rows: ListItem[]) =>
  rows.flatMap((r) => r.checkedPacks ?? r.packs).reduce((sum, p) => sum + p.grams * p.count, 0);
const pots = (port: FakePort, ids: string[]) =>
  now(port)
    .plans.flatMap((plan) => plan.batches)
    .filter((b) => ids.includes(b.id));
const withVersion = (port: FakePort) => potsWith(now(port), VERSION, FAKE_TODAY).map((p) => p.batch.id);
/** Who is warned of which of these pots. */
const warned = (port: FakePort, ids: string[]) =>
  [
    ...new Set(
      affectedMeals(now(port), FAKE_TODAY)
        .filter((a) => a.meal.personId === B && ids.includes(a.batch.id))
        .map((a) => a.batch.id),
    ),
  ].sort();

const edit = async (port: FakePort, writes: (s: Snapshot) => { puts: Write[]; listed?: Write[] }) => {
  const opId = newId();
  await port.dispatch({ opId, kind: 'rows', ...writes(now(port)) });
  return opId;
};
const take = (port: FakePort, row = toBuy(port, VERSION)[0]!) =>
  edit(port, (s) => takeOrdinary(s, row, FAKE_TODAY));

describe('taking the ordinary one', () => {
  it('says first what that means: each pot, its days and who should then not eat it', async () => {
    const port = await open();
    const found = consequences(now(port), VERSION, FAKE_TODAY);
    expect(found.map((c) => c.pot.batch.id)).toEqual(withVersion(port));
    expect(found.length).toBeGreaterThan(1);
    for (const { pot, days, notFor, leftOff, meal } of found) {
      const eaten = pot.plan.meals.filter((m) => m.batchId === pot.batch.id && m.date >= FAKE_TODAY);
      expect(days).toEqual([...new Set(eaten.map((m) => m.date))].sort());
      expect(meal).toBeDefined();
      const eatsIt = eaten.some((m) => m.personId === B);
      // The yoghurt that B leaves off the plate asks nobody to stay away.
      expect([...notFor, ...leftOff].map((m) => m.personId)).toEqual(eatsIt ? [B] : []);
    }
    expect(found.some((c) => c.notFor.length === 1)).toBe(true);
    expect(found.some((c) => c.leftOff.length === 1)).toBe(true);
    // Only a look: nothing is written.
    expect(
      now(port)
        .plans.flatMap((p) => p.batches)
        .some((b) => b.ordinary),
    ).toBe(false);
  });

  it('puts it into every pot with the version, warns, and shows it as taken', async () => {
    const port = await open();
    const ids = withVersion(port);
    const toWarn = consequences(now(port), VERSION, FAKE_TODAY)
      .filter((c) => c.notFor.length + c.leftOff.length > 0)
      .map((c) => c.pot.batch.id)
      .sort();
    expect(warned(port, ids)).toEqual([]);
    const asked = grams(toBuy(port, VERSION));
    expect(asked).toBeGreaterThan(0);

    await take(port);

    expect(withVersion(port)).toEqual([]);
    for (const pot of pots(port, ids)) {
      expect(pot.ordinary).toEqual([FOOD]);
      expect(Object.values(pot.swaps ?? {})).not.toContain(VERSION);
    }
    expect(warned(port, ids)).toEqual(toWarn);
    expect(toBuy(port, VERSION)).toEqual([]);
    expect(rowsOf(port, FOOD).filter((r) => r.checked).length).toBe(1);
  });

  it('is taken back whole by one Undo', async () => {
    const port = await open();
    const before = now(port);
    const opId = await take(port);
    await port.dispatch({ opId: newId(), kind: 'undo', of: opId });
    const sorted = <T extends { id: string }>(rows: T[]) =>
      [...rows].sort((a, b) => a.id.localeCompare(b.id));
    expect(now(port).plans).toEqual(before.plans);
    expect(sorted(now(port).list)).toEqual(sorted(before.list));
  });

  it('stays after an answer or an eater changed, and a new food choice', async () => {
    const port = await open();
    const ids = withVersion(port);
    await take(port);
    const answer = (fine: ('ripened' | 'butter' | 'hidden')[]) =>
      port.dispatch({ opId: newId(), kind: 'savePerson', id: B, patch: { lactoseFree: { fine } } });
    await answer(['butter']);
    await answer(['ripened']);
    await port.dispatch({
      opId: newId(),
      kind: 'savePerson',
      id: 'person-a',
      patch: { lactoseFree: { fine: [] } },
    });
    for (const pot of pots(port, ids)) {
      expect(pot.ordinary).toEqual([FOOD]);
      expect(Object.values(pot.swaps ?? {})).not.toContain(VERSION);
    }
    expect(toBuy(port, VERSION)).toEqual([]);
  });

  it('ends with a dish that is picked anew', async () => {
    const port = await open();
    const ids = withVersion(port);
    await take(port);
    const [id] = ids;
    const other = pots(port, ids).find((b) => b.id !== id)!;
    // Any other dish with yoghurt: it is planned lactose-free again.
    const dish = [...now(port).recipes.values()].find(
      (r) => r.id !== pots(port, [id!])[0]!.recipeId && r.items.some((i) => i.ingredientId === FOOD),
    )!;
    await edit(port, () => ({
      puts: [{ table: 'batches', id: id!, patch: { recipeId: dish.id, swaps: null } }],
    }));
    const [picked] = pots(port, [id!]);
    expect(picked!.ordinary).toBeUndefined();
    expect(picked!.swaps).toEqual({ [FOOD]: VERSION });
    expect(pots(port, [other.id])[0]!.ordinary).toEqual([FOOD]);
    expect(toBuy(port, VERSION).length).toBe(1);
  });

  it('takes a ticked row as the ordinary one that it was, and one Undo puts its tick back', async () => {
    const port = await open();
    const row = toBuy(port, VERSION)[0]!;
    await port.dispatch({ opId: newId(), kind: 'checkItem', itemId: row.id, packs: row.packs });
    const opId = await take(port, rowsOf(port, VERSION)[0]!);
    expect(rowsOf(port, VERSION)).toEqual([]);
    expect(
      rowsOf(port, FOOD)
        .filter((r) => r.checked)
        .map((r) => grams([r])),
    ).toEqual([grams([row])]);
    await port.dispatch({ opId: newId(), kind: 'undo', of: opId });
    expect(rowsOf(port, FOOD)).toEqual([]);
    expect(rowsOf(port, VERSION).map((r) => [r.checked, grams([r])])).toEqual([[true, grams([row])]]);
    expect(withVersion(port).length).toBeGreaterThan(1);
  });

  it('treats all pots as ordinary where one of two packs was lactose-free, and asks for nothing twice', async () => {
    const port = await open();
    const row = toBuy(port, VERSION)[0]!;
    // Less was there than the row asked for; for the rest only the ordinary one.
    const half = [{ grams: row.neededGrams! / 2, count: 1 }];
    await port.dispatch({ opId: newId(), kind: 'checkItem', itemId: row.id, packs: half });
    const rest = toBuy(port, VERSION)[0]!;
    await take(port, rest);
    // No more of the ordinary one was taken than the row still asked for.
    const taken = rowsOf(port, FOOD).find((r) => r.checked)!;
    const exact = [{ grams: rest.neededGrams!, count: 1 }];
    await port.dispatch({ opId: newId(), kind: 'checkItem', itemId: taken.id, packs: exact });
    expect(withVersion(port)).toEqual([]);
    expect(toBuy(port, VERSION)).toEqual([]);
    expect(toBuy(port, FOOD)).toEqual([]);
    expect(grams(rowsOf(port, VERSION))).toBe(half[0]!.grams);
  });

  it('plans the version again once somebody had it after all', async () => {
    const port = await open();
    const ids = withVersion(port);
    const held = pots(port, ids).map((b) => b.swaps);
    await take(port);
    expect(tookOrdinary(now(port), FOOD, FAKE_TODAY).map((p) => p.batch.id)).toEqual(ids);
    await edit(port, (s) => ({ puts: gotLactoseFree(s, FOOD, FAKE_TODAY) }));
    expect(pots(port, ids).map((b) => b.swaps)).toEqual(held);
    for (const pot of pots(port, ids)) expect(pot.ordinary).toBeUndefined();
    expect(tookOrdinary(now(port), FOOD, FAKE_TODAY)).toEqual([]);
    expect(warned(port, ids)).toEqual([]);
    expect(toBuy(port, VERSION).length).toBe(1);
  });
});
