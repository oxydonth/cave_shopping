// privacy: sample-data
// "Fix" on two phones at random, with the real store's rows, stamps and merge, the real port and
// the planner: one plans the week again while the other swaps, eats out, invites guests, cooks or
// ticks a rule. Then both tap "Fix", often without a connection.
import { describe, expect, it, vi } from 'vitest';
import { rng } from '../../domain/random.ts';
import type { DateStr, Id, WeekPlan } from '../../domain/types.ts';
import { buildWeek } from '../../logic/build.ts';
import { randomInput } from '../../logic/test/households.ts';
import { runs } from '../../logic/test/random-week.ts';
import { rowId } from '../../sync/ids.ts';
import type { Sync } from '../../sync/index.ts';
import { toSyncData } from '../../sync/map.ts';
import { openMemorySync } from '../../sync/memory.ts';
import { mergeRow, type StoredRow } from '../../sync/merge.ts';
import { createClock } from '../../sync/stamp.ts';
import type { TableName } from '../../sync/tables.ts';
import { runEdit, undoChanges, type Change as Edit } from '../../sync/tx.ts';
import { context } from '../eating-out/meals.ts';
import { affectedMeals } from '../model/affected.ts';
import { gapsOf } from '../model/fixWeek.ts';
import { cookUses } from '../model/inventory.ts';
import { addDays, createPortioner, eatOut, mealKey } from '../model/logic.ts';
import { swapCandidates } from '../model/swapCandidates.ts';
import { newId, type Change, type Snapshot } from '../port.ts';
import { createRealPort } from '../real/port.ts';
import { fix } from './fix.ts';
import { weekInput } from './weekInput.ts';

vi.setConfig({ testTimeout: 600_000 });

const ROUNDS = Number(import.meta.env['SIM_FIX'] ?? runs(120));
type Tables = Map<TableName, Map<Id, StoredRow>>;

let today: DateStr = '2027-01-09';

function phone(device: string, me: Id) {
  let time = 1_000_000;
  const clock = createClock(device, () => (time += 1000));
  const tables: Tables = new Map();
  const table = (name: TableName) => {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name)!;
  };
  const reader = {
    read: (name: TableName, id: Id) => table(name).get(id),
    rows: (name: TableName) => [...table(name).values()],
  };
  const heard = new Set<() => void>();
  let steps: { opId: Id; changes: Edit[] }[] = [];
  let data = toSyncData(tables, { me, keepsWeight: false });
  const store = (changes: Edit[]) => {
    for (const change of changes) table(change.table).set(change.id, change.after);
    data = toSyncData(tables, { me, keepsWeight: false });
    for (const cb of heard) cb();
  };
  const sync: Sync = {
    ...openMemorySync(),
    snapshot: () => data,
    subscribe: (cb) => (heard.add(cb), () => heard.delete(cb)),
    onSynced: () => () => {},
    async edit(opId, fn, o) {
      const changes = runEdit(reader, clock, fn);
      if (!o?.silent) steps = [...steps, { opId, changes }];
      store(changes);
    },
    async undo(opId) {
      const step = steps.find((s) => s.opId === opId);
      const changes = step && undoChanges(step.changes, reader, clock);
      if (!changes) return { ok: false, reason: 'changedSince' };
      steps = steps.filter((x) => x !== step);
      store(changes);
      return { ok: true };
    },
  };
  const port = createRealPort(sync, { today: () => today, build: async (input) => buildWeek(input) });
  const receive = (other: Tables) => {
    // In the order of the server, which is not the order they were made in here.
    for (const [name, rows] of other)
      for (const [id, row] of [...rows].reverse()) {
        for (const stamp of Object.values(row.stamps)) clock.see({ stamp });
        table(name).set(id, mergeRow(name, table(name).get(id), row));
      }
    store([]);
  };
  const dispatch = (change: object) => port.dispatch({ opId: newId(), ...change } as Change);
  return { tables, sync, port, receive, dispatch, last: () => steps.at(-1)?.opId };
}
type Phone = ReturnType<typeof phone>;

async function exchange(a: Phone, b: Phone) {
  for (const [from, to] of [
    [a, b],
    [b, a],
    [a, b],
  ] as const) {
    to.receive(from.tables);
    await to.port.synced(new Set(['meals']));
  }
}

const PLAN = '0b9a4a7e-6b1c-4e0e-8a11-000000000001';
const planOf = (p: Phone): WeekPlan => p.port.getSnapshot().plans.find((one) => one.id === PLAN)!;
const by = (key: (x: never) => string) => (x: unknown, y: unknown) =>
  key(x as never).localeCompare(key(y as never));
/** Without the order of its rows, which each phone has its own way. */
const content = (plan: WeekPlan) =>
  JSON.stringify([
    [...plan.batches].sort(by((b: WeekPlan['batches'][0]) => b.id)),
    [...plan.meals].sort(by(mealKey as never)),
    [...plan.guests].sort(by((g: WeekPlan['guests'][0]) => `${g.date}|${g.slot}|${g.batchId}`)),
  ]);

const PEOPLE = [1, 2].map((position) => rowId('people', { position }));

const seen = {
  broken: 0,
  noDish: 0,
  gone: 0,
  meals: 0,
  guests: 0,
  unfit: 0,
  some: 0,
  none: 0,
  again: 0,
  differed: 0,
  kept: 0,
};

async function history(seed: number) {
  const random = rng(seed * 31);
  const pick = <T>(all: readonly T[]): T | undefined => all[Math.floor(random() * all.length)];
  const given = randomInput(seed);
  const weekStart = given.weekStart;
  today = given.today;
  const a = phone('aaaaaaaa', PEOPLE[0]!);
  const b = phone('bbbbbbbb', PEOPLE[1]!);
  await a.sync.edit(newId(), (tx) =>
    PEOPLE.forEach((id, at) => tx.put('people', id, { position: at + 1, displayName: `P${at}` })),
  );
  for (const [at, { dailyKcal, proteinMinG, bufferKcal, slotShares }] of given.people.entries())
    await a.dispatch({
      kind: 'savePerson',
      id: PEOPLE[at],
      patch: { dailyKcal, proteinMinG, bufferKcal, slotShares },
    });
  const snap = (p: Phone): Snapshot => p.port.getSnapshot();
  const save = (p: Phone, plan: WeekPlan) => p.dispatch({ kind: 'savePlan', plan, chains: [] });
  const plan = (p: Phone, n: number) => {
    const old = snap(p).plans.find((one) => one.id === PLAN);
    const input = weekInput(snap(p), today, weekStart, {
      plan: old ?? null,
      seed: n,
      guests: old?.guests ?? [],
    });
    const result = buildWeek({ ...input, id: PLAN });
    return save(p, 'plan' in result ? result.plan : result.closest);
  };
  await plan(a, 1);
  await exchange(a, b);
  today = addDays(weekStart, Math.floor(random() * 4) - 1);

  const toCome = (p: Phone) => planOf(p).meals.filter((m) => m.kind === 'batch' && m.date >= today);
  const acts = {
    async swap(p: Phone) {
      const meal = pick(toCome(p).filter((m) => m.slot === 'dinner' || m.slot === 'lunch'));
      if (!meal) return;
      const found = swapCandidates({ snapshot: snap(p), plan: planOf(p), mealKey: mealKey(meal), today });
      if (found.candidates[0]) await save(p, pick(found.candidates)!.plan);
    },
    async out(p: Phone) {
      const meal = pick(toCome(p));
      if (!meal) return;
      const ctx = context(snap(p), today, planOf(p));
      const { options } = eatOut(planOf(p), [meal.personId], meal.date, [meal.slot], 'eatenOut', {}, ctx);
      if (options[0]) await save(p, options[0].plan);
    },
    async guests(p: Phone) {
      const meal = pick(toCome(p));
      if (!meal) return;
      const now = planOf(p);
      const guest = { date: meal.date, slot: meal.slot, batchId: meal.batchId!, servings: 2 };
      const next = {
        ...now,
        guests: [
          ...now.guests.filter(
            (g) => !(g.date === guest.date && g.slot === guest.slot && g.batchId === guest.batchId),
          ),
          guest,
        ],
      };
      const { planningPeople, recipes, ingredients } = snap(p);
      await save(p, createPortioner(planningPeople, recipes, ingredients).solve(next, { from: today }).plan);
    },
    async cook(p: Phone) {
      const s = snap(p);
      const pot = pick(planOf(p).batches.filter((x) => !x.cooked && x.cookDate <= addDays(today, 1)));
      if (!pot) return;
      const others = s.plans.filter((x) => x.id !== PLAN);
      const batches = cookUses(planOf(p), [pot.id], others, s.stock, s.recipes, s.ingredients, today);
      const logs = [{ batchId: pot.id, group: '', netGrams: 1000, potId: null, cookedOn: today }];
      await p.dispatch({ kind: 'cookBatch', batches, logs });
    },
    async rule(p: Phone) {
      const label = pick(['gluten', 'dairy', 'nuts', 'fish', 'meat'])!;
      const labels = [...new Set([...snap(p).people[0]!.excludedLabels, label])];
      await p.dispatch({ kind: 'savePerson', id: PEOPLE[0], patch: { excludedLabels: labels } });
    },
    again: (p: Phone) => plan(p, 2 + Math.floor(random() * 1000)),
  };
  /** For one person only: a pot of their own beside the one they shared. */
  const onlyMe = async (p: Phone) => {
    const shared = toCome(p).filter(
      (m) => new Set(planOf(p).meals.flatMap((o) => (o.batchId === m.batchId ? [o.personId] : []))).size > 1,
    );
    const meal = pick(shared.filter((m) => m.slot === 'dinner' || m.slot === 'lunch'));
    if (!meal) return;
    const only = meal.personId;
    const of = { snapshot: snap(p), plan: planOf(p), mealKey: mealKey(meal), today, only };
    const [first] = swapCandidates(of).candidates;
    if (first) await save(p, first.plan);
  };
  const undo = async (p: Phone) => {
    if (p.last()) await p.dispatch({ kind: 'undo', of: p.last() }).catch(() => {});
  };
  /** The portion of a meal alone, without its pot: what a merge finds hardest. */
  const portion = async (p: Phone) => {
    for (const meal of toCome(p).filter(() => random() < 0.15)) {
      const { personId, date, slot, share } = meal;
      await p.sync.edit(newId(), (tx) =>
        tx.put('meals', { planId: PLAN, personId, date, slot }, { share: (share ?? 1) * 0.99 }),
      );
    }
  };
  const all = { ...acts, onlyMe, undo, portion };
  const some = async (p: Phone, n: number) => {
    for (; n > 0; n--)
      await all[pick(['swap', 'out', 'guests', 'cook', 'rule', 'onlyMe', 'undo', 'portion'] as const)!](p);
  };

  // Both write without knowing of each other, sometimes after the news came one way only.
  await some(b, Math.floor(random() * 3));
  if (random() < 0.4) a.receive(b.tables);
  await acts.again(a);
  if (random() < 0.4) b.receive(a.tables);
  await some(b, Math.floor(random() * 3));
  if (random() < 0.4) await acts.again(a);
  else if (random() < 0.3) await acts.again(b);
  await exchange(a, b);

  for (let round = 0; round < 4; round++) {
    expect(content(planOf(a)), `seed ${seed}: the same before`).toBe(content(planOf(b)));
    const before = structuredClone(planOf(a));
    const s = snap(a);
    const gaps = gapsOf(s, before, today);
    if (gaps.length === 0) return;
    if (round > 0) seen.again++;
    else {
      seen.broken++;
      if (gapsOf(s, before, today, false).length > 0) seen.noDish++;
      if (gapsOf(s, before, today, false).some((g) => g.key)) seen.gone++;
      seen.meals += gaps.filter((g) => g.key).length;
      seen.guests += gaps.filter((g) => !g.key).length;
      seen.unfit += gaps.length - gapsOf(s, before, today, false).length;
    }
    // Sometimes one does something else first, which the other has not heard of.
    const alone = round === 0 && random() < 0.3;
    if (alone) await some(b, 1);
    const own = structuredClone(planOf(b));
    const signal = new AbortController().signal;
    const [first, second] = [await fix(a.port, PLAN, today, signal), await fix(b.port, PLAN, today, signal)];

    // On each phone alone: only the gaps have changed.
    const phones = [
      [a, before],
      [b, own],
    ] as const;
    for (const [p, was] of phones) {
      const now = planOf(p);
      const gap = new Set(
        gapsOf(snap(p), was, today).flatMap((g) => g.people.map((id) => `${id}|${g.date}|${g.slot}`)),
      );
      for (const meal of was.meals) {
        if (gap.has(mealKey(meal))) continue;
        const after = now.meals.find((m) => mealKey(m) === mealKey(meal))!;
        const pot = was.batches.find((x) => x.id === meal.batchId);
        const { share, without, ...rest } = meal;
        expect(after, `seed ${seed}: ${mealKey(meal)}`).toMatchObject(rest);
        // Eaten, cooked or eaten out: to the last gram.
        if (meal.date < today || meal.kind !== 'batch' || pot?.cooked) expect(after.share).toBe(share);
        // More may be left off the plate, never less.
        expect(after.without ?? []).toEqual(expect.arrayContaining(without ?? []));
        seen.kept++;
      }
      for (const pot of was.batches) {
        const after = now.batches.find((x) => x.id === pot.id);
        if (pot.cooked || (after && pot.cookDate < today)) expect(after).toEqual(pot);
        else if (after) expect({ ...after, scale: 0 }).toEqual({ ...pot, scale: 0 });
        else expect(was.meals.some((m) => m.batchId === pot.id && !gap.has(mealKey(m)))).toBe(false);
      }
      const invited = (x: WeekPlan) => x.guests.reduce((sum, g) => sum + g.servings, 0);
      expect(invited(now), `seed ${seed}: guests`).toBeCloseTo(invited(was));
      // Nobody gets what they must not eat: neither what was open, nor anything that stayed.
      const wrong = affectedMeals(snap(p), today).filter((x) => x.because.length > 0);
      if (p !== b || !alone) {
        const reply = p === a ? first : second;
        if (reply !== 'none') expect(wrong, `seed ${seed}: allergies`).toEqual([]);
        if (reply === 'fixed') expect(gapsOf(snap(p), now, today), `seed ${seed}`).toEqual([]);
        if (reply === 'some') seen.some++;
        if (reply === 'none') seen.none++;
      }
    }
    // The same state gives the same week, without a word between them.
    if (!alone) expect(content(planOf(b)), `seed ${seed}: one answer`).toBe(content(planOf(a)));
    else seen.differed++;
    const bought = JSON.stringify([snap(a).lots, snap(a).moves, snap(a).cookLogs]);
    if (first === 'fixed' && !alone && random() < 0.2) {
      await a.port.dispatch({ opId: newId(), kind: 'undo', of: a.last()! });
      expect(content(planOf(a)), `seed ${seed}: undone`).toBe(content(before));
      expect(await fix(a.port, PLAN, today, signal)).toBe('fixed');
    }
    expect(JSON.stringify([snap(a).lots, snap(a).moves, snap(a).cookLogs])).toBe(bought);
    await exchange(a, b);
    expect(content(planOf(a)), `seed ${seed}: the same after`).toBe(content(planOf(b)));
    if (first === 'none' || first === 'some') return;
    if (!alone) expect(gapsOf(snap(a), planOf(a), today), `seed ${seed}: closed`).toEqual([]);
  }
  expect.unreachable(`seed ${seed}: still broken after four rounds`);
}

describe('two phones that both tap "Fix"', () => {
  it('get the same week, in which only the gaps have changed', async () => {
    const from = Number(import.meta.env['SIM_FROM'] ?? 1);
    for (let seed = from; seed < from + ROUNDS; seed++) await history(seed);
    // Every kind of gap was there, also guests alone and a dish that somebody must not eat.
    expect(seen.broken, JSON.stringify(seen)).toBeGreaterThan(ROUNDS / 20);
    expect(Math.min(seen.gone, seen.guests, seen.unfit, seen.differed)).toBeGreaterThan(0);
  });
});
