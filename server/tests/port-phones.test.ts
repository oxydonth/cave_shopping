// privacy: sample-data
// The app's port on two phones: the real engine and store against the real service and SQL.
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ingredients } from '../../src/data/ingredients/index.ts';
import { recipes } from '../../src/data/recipes/index.ts';
import { rng } from '../../src/domain/random.ts';
import type {
  Batch,
  DateStr,
  Id,
  ListItem,
  Meal,
  Person,
  StockAction,
  WeekPlan,
} from '../../src/domain/types.ts';
import { buildWeek } from '../../src/logic/build.ts';
import { randomInput } from '../../src/logic/test/households.ts';
import { WEEK_START } from '../../src/logic/test/inputs.ts';
import { runs } from '../../src/logic/test/random-week.ts';
import { createEngine, type Send } from '../../src/sync/engine.ts';
import { rowId, uuidV5 } from '../../src/sync/ids.ts';
import type { Sync } from '../../src/sync/index.ts';
import { newDevice } from '../../src/sync/stamp.ts';
import { openStore } from '../../src/sync/store.ts';
import { context } from '../../src/ui/eating-out/meals.ts';
import '../../src/ui/list/routes.tsx';
import { boughtActions, cookUses, toWrites } from '../../src/ui/model/inventory.ts';
import { affectedMeals } from '../../src/ui/model/affected.ts';
import { gotLactoseFree, takeOrdinary, tookOrdinary } from '../../src/ui/model/ordinary.ts';
import {
  addDays,
  allocate,
  createPortioner,
  eatersOf,
  eatOut,
  guestShare,
  itemsForBatch,
  mealKey,
  notFor,
  SHARE_TOLERANCE,
  swapsFor,
  swapsPrint,
} from '../../src/ui/model/logic.ts';
import { newId, type Snapshot, UndoRefused } from '../../src/ui/port.ts';
import type { Catalogue } from '../../src/ui/real/afterChange.ts';
import { createRealPort, type Port } from '../../src/ui/real/port.ts';
import { freezeLines, storeLine } from '../../src/ui/stock/freezing.ts';
import { isLoose } from '../../src/logic/packs.ts';
import { openPlans } from '../../src/ui/model/deriveList.ts';
import { swapCandidates } from '../../src/ui/model/swapCandidates.ts';
import { unmarked } from '../../src/ui/model/unmarked.ts';
import { weekInput } from '../../src/ui/week/weekInput.ts';
import { asOwner, rows } from './harness.ts';
import {
  call,
  closeServed,
  open,
  passwordOf,
  phone as networkPhone,
  prepareServed,
  serve,
  type Served,
} from './served.ts';
import { contents, personA, personB } from './world.ts';

// Two phones, a database and whole weeks: slow on a busy machine.
vi.setConfig({ testTimeout: 300_000 });
beforeAll(prepareServed, 60_000);

// A random history must fail again when it is run again: its steps and its ids follow from seeds, which
// whatever fails in it names. Left to chance is the time: stamps are the clock's, so that two edits may
// fall in one millisecond or not, and `written` waits by a timer for what follows from a sync.

/** Which history runs, and how far it has come. */
let told: (() => string) | null = null;

afterEach(async ({ task }) => {
  // Also a time limit that ran out says where.
  if (told) for (const error of task.result?.errors ?? []) error.message = `${told()}: ${error.message}`;
  told = null;
  await closeServed();
  vi.restoreAllMocks();
});

/** Gives the ids of phones, rows and steps from now on. */
function seededIds(seed: number): void {
  const bits = rng(seed + 1_000_000);
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(bits() * 16).toString(16)).join('');
  vi.spyOn(crypto, 'randomUUID').mockImplementation(
    () => `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`,
  );
}

interface Phone {
  port: Port;
  engine: Awaited<ReturnType<typeof createEngine>>;
  online: boolean;
  /** Rows that the server did not take. */
  refused: unknown[];
  /** How many rows it has sent. */
  sent: number;
}

type Bends = (table: string, row: Record<string, unknown>) => void;

/** What both phones take for today. */
let today: DateStr;
let devices = 0;

async function phone(
  s: Served,
  name: 'person-a' | 'person-b',
  {
    catalogue,
    isOld = false,
    says,
    hears,
  }: {
    catalogue?: Catalogue | undefined;
    /** An app from before pots had products: it works out none, and keeps what it does not know. */
    isOld?: boolean;
    /** What it sends of a row, and reads of one, that is not as it is. */
    says?: Bends;
    hears?: Bends;
  } = {},
): Promise<Phone> {
  const from = networkPhone(`login of ${name}`);
  const made = { online: true, refused: [] as unknown[], sent: 0 };
  const send: Send = async (path, body) => {
    if (!made.online) throw new Error('offline');
    const bend = (carried: unknown, change: Bends) => {
      for (const { table, row } of (carried as { rows?: { table: string; row: Record<string, unknown> }[] })
        .rows ?? [])
        change(table, row);
    };
    if (says && body) bend(body, says);
    const reply = await call(s, from, path, body ? { body } : {});
    if (hears) bend(reply.body, hears);
    if (path === '/api/push' && reply.status === 200) {
      const sent = (body as { rows: { table: string; row: object }[] }).rows;
      made.sent += sent.length;
      for (const { index, code } of reply.body.rejected as { index: number; code: string }[])
        made.refused.push({ code, ...sent[index] });
    }
    return { status: reply.status, body: reply.body };
  };
  const store = await openStore(newDevice, `port-${++devices}`);
  const engine = await createEngine({ store, send });
  open.push(async () => engine.close());
  const body = { name, password: passwordOf(name), confirm: true };
  expect((await call(s, from, '/api/signin', { body })).body).toEqual({ result: 'ok' });
  await engine.signedIn(name);
  await engine.sync();
  // The app from before writes what people do, and works out no pot.
  const port = isOld
    ? (undefined as never)
    : createRealPort(engine as unknown as Sync, { today: () => today, catalogue });
  return Object.assign(made, { port, engine });
}

/** What follows from a sync is written after it. */
const written = () => new Promise((done) => setTimeout(done, 50));

/** Both send and take until both have all. */
async function settle(...phones: Phone[]): Promise<void> {
  for (const one of phones) one.online = true;
  for (const one of [...phones, ...phones]) {
    await one.engine.sync();
    await written();
  }
  for (const one of phones) {
    expect(one.refused).toEqual([]);
    expect(one.engine.state().unsent).toBe(0);
  }
}

const dispatch = (on: Phone, change: object) =>
  on.port.dispatch({ opId: newId(), ...change } as Parameters<Port['dispatch']>[0]);

const planOf = (on: Phone, id: Id): WeekPlan => on.port.getSnapshot().plans.find((p) => p.id === id)!;
const storedPlan = (on: Phone, id: Id): WeekPlan => on.engine.snapshot().plans.find((p) => p.id === id)!;

const target = (id: Id, dailyKcal: number) => ({
  kind: 'savePerson',
  id,
  patch: {
    dailyKcal,
    proteinMinG: 90,
    bufferKcal: 0,
    slotShares: { breakfast: 0.25, lunch: 0.3, dinner: 0.35, snack: 0.1 },
  },
});

/** Saturday; the week is built the day before. */
const START = '2027-03-06';

/** A week of the built-in dishes, built and saved as the screens do it. */
async function build(on: Phone, seed = 1, wanted?: (plan: WeekPlan) => boolean): Promise<Id> {
  const id = newId();
  for (; seed <= 40; seed++) {
    const input = weekInput(on.port.getSnapshot(), today, START, { seed });
    const result = await on.port.build({ ...input, id }, new AbortController().signal);
    const plan = 'plan' in result ? result.plan : result.closest;
    if (wanted && !wanted(plan)) continue;
    await dispatch(on, { kind: 'savePlan', plan, chains: [] });
    return id;
  }
  throw new Error('No week with the wanted dishes');
}

type Options = Parameters<typeof phone>[2];

async function household(
  s: Served,
  ofB: Options = {},
  ofA: Options = {},
  wanted?: (plan: WeekPlan) => boolean,
) {
  today = addDays(START, -1);
  const a = await phone(s, 'person-a', ofA);
  const b = await phone(s, 'person-b', ofB);
  await dispatch(a, target(personA, 2400));
  await dispatch(a, target(personB, 1900));
  await settle(a, b);
  const id = await build(a, 1, wanted);
  await settle(a, b);
  return { a, b, id };
}

/** The meals of a pot, one for each day and slot it is eaten at. */
const sittings = (plan: WeekPlan, batchId: Id): Meal[] => [
  ...new Map(plan.meals.filter((m) => m.batchId === batchId).map((m) => [`${m.date}|${m.slot}`, m])).values(),
];
/** Pots cooked after the first day and eaten more than once, the earliest first. */
const shared = (plan: WeekPlan): Batch[] =>
  plan.batches
    .filter((batch) => batch.cookDate > START && sittings(plan, batch.id).length > 1)
    .sort((x, y) => x.cookDate.localeCompare(y.cookDate));

/** As the sheet of a meal does it: solve from today, then save the week. */
async function guests(on: Phone, id: Id, meal: Meal, servings: number): Promise<void> {
  const s = on.port.getSnapshot();
  const plan = planOf(on, id);
  const guest = { date: meal.date, slot: meal.slot, batchId: meal.batchId!, servings };
  const next = { ...plan, guests: [...plan.guests, guest] };
  const solver = createPortioner(s.planningPeople, s.recipes, s.ingredients);
  await dispatch(on, { kind: 'savePlan', plan: solver.solve(next, { from: today }).plan, chains: [] });
}

/** Offline, each phone adds guests to another meal of the same pots; then both sync. */
async function bothAddGuests(a: Phone, b: Phone, id: Id, pots: Batch[]): Promise<void> {
  a.online = b.online = false;
  for (const [at, on] of [a, b].entries()) {
    for (const pot of pots) await guests(on, id, sittings(planOf(on, id), pot.id)[at]!, 3);
  }
  await settle(a, b);
}

/** Everything that says how much of a pot: shown, cooked and weighed alike. */
function amounts(plan: WeekPlan, batchId: Id) {
  const { scale } = plan.batches.find((batch) => batch.id === batchId)!;
  const shares = plan.meals
    .filter((m) => m.batchId === batchId)
    .map((m) => `${m.personId} ${m.date} ${m.slot} ${m.share}`)
    .sort();
  const forGuests = plan.guests
    .filter((guest) => guest.batchId === batchId)
    .reduce((sum, guest) => sum + guestShare(guest, scale), 0);
  const asked = plan.meals.filter((m) => m.batchId === batchId).reduce((sum, m) => sum + m.share!, forGuests);
  return { scale, shares, asked };
}

/** As "Mark as cooked" does it. */
async function cook(on: Phone, id: Id, batchId: Id, netGrams: number): Promise<void> {
  const s = on.port.getSnapshot();
  const plan = planOf(on, id);
  const others = s.plans.filter((p) => p.id !== id);
  const batches = cookUses(plan, [batchId], others, s.stock, s.recipes, s.ingredients, today);
  const logs = [{ batchId, group: '', netGrams, potId: null, cookedOn: today }];
  await dispatch(on, { kind: 'cookBatch', batches, logs });
}

/** "Yesterday as planned?": "Yes", or "Not quite" with the dishes in `not` unticked. */
async function answer(on: Phone, not: (batch: Batch) => boolean = () => false): Promise<Id | undefined> {
  const s = on.port.getSnapshot();
  const open_ = unmarked(s, today);
  if (!open_.length) return undefined;
  const eaten = open_.filter((u) => !not(u.batch));
  const left = open_.filter((u) => not(u.batch));
  const ids = eaten.map((u) => u.batch.id);
  const plan = eaten[0]?.plan;
  const batches = plan
    ? cookUses(plan, ids, [], s.stock, s.recipes, s.ingredients, today, { lots: s.lots })
    : [];
  const logs = eaten.map(({ batch }) => ({
    batchId: batch.id,
    group: null,
    cookedOn: batch.cookDate,
    netGrams: null,
    potId: null,
  }));
  const skip = left.flatMap((u) => u.past.map((meal) => ({ planId: u.plan.id, meal })));
  const opId = newId();
  await on.port.dispatch({ opId, kind: 'cookBatch', batches, logs, skip });
  return opId;
}

describe('two phones', () => {
  it('show the same amounts before, on and after the cooking day, and store what was shown', async () => {
    const s = await serve();
    const { a, b, id } = await household(s);
    const [pot, other] = shared(planOf(a, id));
    await bothAddGuests(a, b, id, [pot!, other!]);

    // What the two stored together asks for more than the pot holds.
    expect(amounts(storedPlan(a, id), pot!.id).asked).toBeGreaterThan(1.01);
    const shown = amounts(planOf(a, id), pot!.id);
    const shownOther = amounts(planOf(a, id), other!.id);
    expect(shown.asked).toBeLessThanOrEqual(1 + 1e-6);
    expect(shown.scale).toBeGreaterThan(amounts(storedPlan(a, id), pot!.id).scale);
    for (const day of [addDays(pot!.cookDate, -1), pot!.cookDate, addDays(pot!.cookDate, 1)]) {
      today = day;
      for (const on of [a, b]) {
        await on.port.renew();
        expect(amounts(planOf(on, id), pot!.id), day).toEqual(shown);
      }
    }
    today = pot!.cookDate;
    await settle(a, b);
    await cook(a, id, pot!.id, 1500);
    await settle(a, b);
    for (const on of [a, b]) {
      expect(amounts(storedPlan(on, id), pot!.id)).toEqual(shown);
      expect(amounts(planOf(on, id), pot!.id)).toEqual(shown);
      // Cooking one pot changes nothing about the next one.
      expect(amounts(planOf(on, id), other!.id)).toEqual(shownOther);
    }
  });

  it('keep the other phone’s swap of a dish when one pot is cooked', async () => {
    const s = await serve();
    const { a, b, id } = await household(s);
    const [pot, other] = shared(planOf(a, id));
    await bothAddGuests(a, b, id, [pot!, other!]);
    const shownOther = amounts(planOf(a, id), other!.id);
    expect(shownOther.scale).not.toBe(amounts(storedPlan(a, id), other!.id).scale);

    // The other phone swaps the second dish; this one has not heard of it when it cooks the first.
    today = pot!.cookDate;
    a.online = false;
    const plan = planOf(b, id);
    const dish = [...b.port.getSnapshot().recipes.keys()].find(
      (recipe) => !plan.batches.some((batch) => batch.recipeId === recipe),
    )!;
    const batches = plan.batches.map((batch) =>
      batch.id === other!.id ? { ...batch, recipeId: dish } : batch,
    );
    await dispatch(b, { kind: 'savePlan', plan: { ...plan, batches }, chains: [] });
    await b.engine.sync();
    const shown = amounts(planOf(a, id), pot!.id);
    await cook(a, id, pot!.id, 1500);
    await settle(a, b);

    for (const on of [a, b]) {
      const now = storedPlan(on, id);
      expect(now.batches.find((batch) => batch.id === other!.id)!.recipeId).toBe(dish);
      expect(now.batches.find((batch) => batch.id === pot!.id)!.cooked).toBe(true);
      expect(amounts(now, pot!.id)).toEqual(shown);
    }
  });

  it('renew the list on a new day, without a change by anyone', async () => {
    const s = await serve();
    const { a, b } = await household(s);
    const list = (on: Phone) =>
      on.port
        .getSnapshot()
        .list.filter((row) => row.source === 'plan' && !row.checked)
        .map((row) => `${row.ingredientId} ${row.neededGrams}`)
        .sort();
    const was = list(a);
    // Some dishes are past now: what only they needed is not to be bought any more.
    today = addDays(START, 5);
    expect(list(a)).toEqual(was);
    const heard = vi.fn();
    a.port.subscribe(heard);
    await a.port.renew();
    expect(heard).toHaveBeenCalled();
    expect(list(a)).not.toEqual(was);
    await settle(a, b);
    expect(list(b)).toEqual(list(a));
    const edit = vi.spyOn(a.engine, 'edit');
    await a.port.renew();
    expect(edit).not.toHaveBeenCalled();
  });

  it('leave guests on a pot that was cooked but not marked as the screen wrote them', async () => {
    const s = await serve();
    const { a, b, id } = await household(s);
    const pot = shared(planOf(a, id)).find((batch) =>
      sittings(planOf(a, id), batch.id).some((m) => m.date > batch.cookDate),
    )!;
    const later = sittings(planOf(a, id), pot.id).find((m) => m.date > pot.cookDate)!;
    today = later.date;
    // Far more than what is left of it: everybody goes without, and no pot grows afterwards.
    await guests(a, id, later, 12);
    await settle(a, b);
    for (const on of [a, b]) {
      expect(amounts(storedPlan(on, id), pot.id).asked).toBeGreaterThan(1.01);
      expect(planOf(on, id)).toBe(storedPlan(on, id));
    }
  });

  it('leave a replaced week as it is', async () => {
    const s = await serve();
    const { a, b, id } = await household(s);
    const [pot] = shared(planOf(a, id));
    await bothAddGuests(a, b, id, [pot!]);
    const next = await build(a, 2);
    await settle(a, b);
    for (const on of [a, b]) {
      const snapshot: Snapshot = on.port.getSnapshot();
      expect(amounts(storedPlan(on, id), pot!.id).asked).toBeGreaterThan(1.01);
      expect(planOf(on, id)).toBe(storedPlan(on, id));
      expect(Object.keys(snapshot.problems)).toContain(next);
      expect(Object.keys(snapshot.problems)).not.toContain(id);
    }
  });
});

describe('lactose-free on two phones', () => {
  it('shows the later pots alike, and keeps what a pot cooked without the news used', async () => {
    const s = await serve();
    const { a, b, id } = await household(s);
    const milk = (lactoseFree: object | undefined) =>
      dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree } });
    await milk(undefined);
    await settle(a, b);
    // A dish with yoghurt in a later pot, eaten by both.
    const { id: potId } = shared(planOf(a, id))[0]!;
    const plan = planOf(a, id);
    const batches = plan.batches.map((batch) => {
      const next = { ...batch, recipeId: 'mirza-ghasemi' };
      delete next.swaps;
      return batch.id === potId ? next : batch;
    });
    await dispatch(a, { kind: 'savePlan', plan: { ...plan, batches }, chains: [] });
    await settle(a, b);
    const pot = (of: WeekPlan) => of.batches.find((batch) => batch.id === potId)!;
    expect(pot(planOf(a, id)).swaps).toBeUndefined();

    await milk({ fine: [] });
    await settle(a, b);
    for (const on of [a, b]) {
      expect(Object.keys(pot(planOf(on, id)).swaps!)).toEqual(['yoghurt-3-5']);
      expect(pot(storedPlan(on, id)).swaps).toEqual(pot(planOf(on, id)).swaps);
    }
    expect(planOf(b, id).batches).toEqual(planOf(a, id).batches);

    // Switched off and on again while the other phone is offline; that one cooks meanwhile.
    await milk(undefined);
    await settle(a, b);
    b.online = false;
    await milk({ fine: [] });
    await a.engine.sync();
    today = pot(planOf(b, id)).cookDate;
    await cook(b, id, potId, 1500);
    await settle(a, b);
    for (const on of [a, b]) {
      expect(pot(planOf(on, id))).toMatchObject({ cooked: true });
      expect(pot(planOf(on, id)).swaps).toBeUndefined();
    }
  });
});

describe('lactose-free on two phones that did not hear of each other', () => {
  it('keeps the dish that one phone chose while the other was giving the answer', async () => {
    const s = await serve();
    const { a, b, id } = await household(s);
    const { id: potId } = shared(planOf(a, id))[0]!;
    const pot = (of: WeekPlan) => of.batches.find((batch) => batch.id === potId)!;
    const dish = async (on: Phone, recipeId: string) => {
      const plan = planOf(on, id);
      const batches = plan.batches.map((batch) => (batch.id === potId ? { ...batch, recipeId } : batch));
      await dispatch(on, { kind: 'savePlan', plan: { ...plan, batches }, chains: [] });
    };
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: undefined } });
    await dish(a, 'mirza-ghasemi');
    await settle(a, b);

    // First the dish, then the answer: the phone that gives it still holds the old dish.
    a.online = false;
    await dish(a, 'kuku-sabzi');
    await dispatch(b, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: [] } } });
    await b.engine.sync();
    await settle(a, b);
    for (const on of [a, b]) {
      expect(pot(planOf(on, id)).recipeId).toBe('kuku-sabzi');
      expect(Object.keys(pot(planOf(on, id)).swaps!)).toEqual(['yoghurt-3-5']);
      expect(pot(storedPlan(on, id)).swaps).toEqual(pot(planOf(on, id)).swaps);
    }
  });

  it('stores "no milk at all" with nothing left of what was fine before', async () => {
    const s = await serve();
    const { a, b } = await household(s);
    const milk = async () => {
      const { people } = (await contents(s.w.db, s.w.home)) as {
        people: { id: Id; milk: string | null; milk_fine: string[] | null }[];
      };
      const row = people.find((person) => person.id === personA)!;
      return [row.milk, row.milk_fine];
    };
    const save = (patch: object) => dispatch(a, { kind: 'savePerson', id: personA, patch });
    for (const none of [
      () => dispatch(a, { kind: 'setLabel', personId: personA, label: 'lactose', on: true }),
      () => save({ excludedLabels: ['lactose'] }),
    ]) {
      await save({ lactoseFree: { fine: ['butter'] } });
      await settle(a, b);
      expect(await milk()).toEqual(['lactoseFree', ['butter']]);
      await none();
      await settle(a, b);
      expect(await milk()).toEqual(['none', null]);
    }
  });
});

describe('lactose-free on two phones that read the same rows differently', () => {
  /** Rounds of both, without asking that all was taken. */
  const rounds = async (a: Phone, b: Phone, n = 4) => {
    for (let round = 0; round < n; round++)
      for (const on of [a, b]) {
        await on.engine.sync();
        await written();
      }
  };
  /** A later pot with yoghurt on the plate, eaten by both. */
  const yoghurtPot = async (a: Phone, b: Phone, id: Id) => {
    const { id: potId } = shared(planOf(a, id))[0]!;
    const plan = planOf(a, id);
    const batches = plan.batches.map((batch) =>
      batch.id === potId ? { ...batch, recipeId: 'mirza-ghasemi' } : batch,
    );
    await dispatch(a, { kind: 'savePlan', plan: { ...plan, batches }, chains: [] });
    // The sample's first person is lactose-free: not yet, so that the answer is news.
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: undefined } });
    await settle(a, b);
    return (on: Phone) => storedPlan(on, id).batches.find((batch) => batch.id === potId)!;
  };
  const stops = async (a: Phone, b: Phone) => {
    await rounds(a, b);
    const sent = a.sent + b.sent;
    await rounds(a, b);
    expect(a.sent + b.sent).toBe(sent);
  };

  it('stops writing where one app drops a word of an answer that it does not know', async () => {
    const s = await serve();
    const drops: Bends = (table, row) => {
      if (table === 'people' && Array.isArray(row.milk_fine))
        row.milk_fine = row.milk_fine.filter((word) => word !== 'hidden');
    };
    const { a, b, id } = await household(s, { hears: drops });
    const pot = await yoghurtPot(a, b, id);
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: ['hidden'] } } });
    await stops(a, b);
    for (const on of [a, b]) expect(Object.keys(pot(on).swaps!)).toEqual(['yoghurt-3-5']);
  });

  it('works no pot out from an answer that the server refused', async () => {
    const s = await serve();
    // The server takes no word twice.
    let isBent = false;
    const says: Bends = (table, row) => {
      if (isBent && table === 'people' && row.milk === 'lactoseFree') row.milk_fine = ['butter', 'butter'];
    };
    const { a, b, id } = await household(s, {}, { says });
    const pot = await yoghurtPot(a, b, id);
    isBent = true;
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: [] } } });
    await stops(a, b);
    expect(a.engine.state().rejected).toBe(1);
    // The other phone has its way, which the first one leaves and warns of.
    for (const on of [a, b]) expect(pot(on).swaps).toBeUndefined();
    const warned = (on: Phone) =>
      affectedMeals(on.port.getSnapshot(), today, true).some((one) => one.batch.id === pot(on).id);
    expect([warned(a), warned(b)]).toEqual([true, false]);
  });

  it('works out anew after the correction what was swapped while an answer was refused', async () => {
    const s = await serve();
    // The server takes no word twice.
    let isBent = false;
    const says: Bends = (table, row) => {
      if (isBent && table === 'people' && row.milk === 'all') row.milk_fine = ['butter', 'butter'];
    };
    const { a, b, id } = await household(s, {}, { says });
    const pot = await yoghurtPot(a, b, id);
    const answer = (lactoseFree: { fine: [] } | undefined) =>
      dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree } });
    await answer({ fine: [] });
    await settle(a, b);
    expect(Object.keys(pot(a).swaps!)).toEqual(['yoghurt-3-5']);
    isBent = true;
    await answer(undefined);
    await rounds(a, b);
    expect(a.engine.state().rejected).toBe(1);
    // A dish there and back, as this phone proposes it: with ordinary food.
    const { id: potId } = pot(a);
    for (const recipeId of ['yeralma-yumurta', 'mirza-ghasemi']) {
      const plan = planOf(a, id);
      const batches = plan.batches.map((batch) =>
        batch.id === potId ? { ...batch, recipeId, swaps: {} } : batch,
      );
      await dispatch(a, { kind: 'savePlan', plan: { ...plan, batches }, chains: [] });
      // Nothing vouches for it any more, and nothing is worked out from what only this phone has.
      expect(pot(a).swapsFor).toBeUndefined();
    }
    await answer({ fine: [] });
    await stops(a, b);
    for (const on of [a, b]) expect(Object.keys(pot(on).swaps ?? {})).toEqual(['yoghurt-3-5']);
  });

  it('works a pot out again once a person changes an answer here, round after round', async () => {
    const s = await serve();
    const { a, b, id } = await household(s);
    const pot = await yoghurtPot(a, b, id);
    const answer = (lactoseFree: { fine: [] } | undefined) =>
      dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree } });
    const { id: potId } = pot(a);
    const other = [...recipes.values()].find(
      (dish) => dish.id !== 'mirza-ghasemi' && dish.items.some((row) => row.ingredientId === 'yoghurt-3-5'),
    )!;
    // Each of the two brakes holds after it has written for both dishes once.
    const picks = [other.id, 'mirza-ghasemi'];
    for (const [round, recipeId] of [...picks, ...picks, ...picks].entries()) {
      await answer(undefined);
      await settle(a, b);
      b.online = false;
      await answer({ fine: [] });
      // The other phone does not know of it yet and picks with ordinary food.
      const plan = planOf(b, id);
      const batches = plan.batches.map((batch) => (batch.id === potId ? { ...batch, recipeId } : batch));
      await dispatch(b, { kind: 'savePlan', plan: { ...plan, batches }, chains: [] });
      b.online = true;
      await stops(a, b);
      for (const on of [a, b])
        expect(Object.keys(pot(on).swaps ?? {}), `round ${round}`).toEqual(['yoghurt-3-5']);
    }
  });

  it('writes over each other fingerprint that comes, also towards the same products', async () => {
    const s = await serve();
    // The app from before writes what it is told to, and works out no pot.
    const { a, b, id } = await household(s, { isOld: true });
    const pot = await yoghurtPot(a, b, id);
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: [] } } });
    await settle(a, b);
    const { id: potId } = shared(planOf(a, id))[0]!;
    for (const swapsFor of ['1:0000000000000001', '1:0000000000000002']) {
      await (b.engine as unknown as Sync).edit(newId(), (tx) =>
        tx.put('batches', potId, { swaps: null, swapsFor }),
      );
      await stops(a, b);
      expect(Object.keys(pot(a).swaps ?? {})).toEqual(['yoghurt-3-5']);
    }
  });
});

describe('lactose-free on two phones with different food data', () => {
  it('holds in every pot what one phone wrote, and nobody writes again', async () => {
    // One phone has the newer app, in which the dish takes no yoghurt any more.
    const dish = recipes.get('mirza-ghasemi')!;
    const items = dish.items.filter((row) => row.ingredientId !== 'yoghurt-3-5');
    const newer = new Map(recipes).set(dish.id, { ...dish, items });
    const s = await serve();
    const { a, b, id } = await household(s, { catalogue: { ingredients, recipes: newer } });
    const [first, second] = shared(planOf(a, id));
    const pot = (of: WeekPlan, potId: Id) => of.batches.find((batch) => batch.id === potId)!;
    const dishes = async (on: Phone, recipeId: string, pots = [first!.id, second!.id]) => {
      const plan = planOf(on, id);
      const batches = plan.batches.map((batch) => (pots.includes(batch.id) ? { ...batch, recipeId } : batch));
      const opId = newId();
      await on.port.dispatch({ opId, kind: 'savePlan', plan: { ...plan, batches }, chains: [] });
      return opId;
    };
    /** Both show and hold `swaps`, and neither sends anything more. */
    const both = async (potId: Id, swaps: object) => {
      await settle(a, b);
      const sent = a.sent + b.sent;
      await settle(a, b);
      expect(a.sent + b.sent).toBe(sent);
      for (const on of [a, b]) {
        expect(pot(planOf(on, id), potId).swaps ?? {}).toEqual(swaps);
        expect(pot(storedPlan(on, id), potId).swaps ?? {}).toEqual(swaps);
      }
    };
    await dishes(a, 'kuku-sabzi');
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: [] } } });
    await settle(a, b);

    // Picked on the phone whose data put yoghurt in it: the other one leaves the product there.
    const saved = await dishes(a, 'mirza-ghasemi');
    const shown = pot(planOf(a, id), first!.id).swaps!;
    expect(Object.keys(shown)).toEqual(['yoghurt-3-5']);
    await both(first!.id, shown);
    await dispatch(a, { kind: 'undo', of: saved });
    await both(first!.id, shown);
    for (const on of [a, b]) expect(pot(planOf(on, id), first!.id).recipeId).toBe('kuku-sabzi');

    // Picked on the other one: by its data there is nothing to swap, and the first one says so.
    await dishes(b, 'mirza-ghasemi', [second!.id]);
    await both(second!.id, {});
    const warned = (on: Phone) =>
      affectedMeals(on.port.getSnapshot(), today, true).some((one) => one.batch.id === second!.id);
    expect([warned(a), warned(b)]).toEqual([true, false]);
  });
});

/** Dishes with and without food that has a lactose-free version. */
const DISHES = [
  // Yoghurt on the plate, which whoever avoids it leaves off, and cooked in.
  'mirza-ghasemi',
  'kuku-sabzi',
  'adas-polo',
  'mast-o-khiar',
  'tahchin-morgh',
  // Milk, for which the two phones have other data.
  'senfeier',
  'spaghetti-hackbaellchen',
  'overnight-oats-beeren',
];
const milky = (id: Id) => {
  const food = ingredients.get(id)!;
  return food.labels.includes('lactose') || food.versionOf !== undefined;
};

describe('what a pot holds, over random days of two phones and an app from before', () => {
  it('is shown, listed and stored alike, and said where it does not suit', async () => {
    // One phone's food data has no lactose-free milk.
    const other = new Map(ingredients);
    for (const food of ingredients.values())
      if (food.versionOf === 'milk-1-5') other.set(food.id, { ...food, retired: true });

    // Two, each some seconds: CI is to stay quick.
    for (let seed = 1; seed <= 2; seed++) {
      seededIds(seed);
      const random = rng(seed);
      const pick = <T>(all: readonly T[]): T | undefined => all[Math.floor(random() * all.length)];
      const s = await serve();
      const { a, b, id } = await household(s, { catalogue: { ingredients: other, recipes } });
      const old = await phone(s, 'person-b', { isOld: true });
      const done = new Map<Phone, Id[]>([
        [a, []],
        [b, []],
      ]);
      const pots = () => planOf(a, id).batches;
      let last = new Map<Id, string>();
      let hadOther = false;
      let step = 0;
      told = () => `seed ${seed}, step ${step}`;

      const check = async () => {
        const at = `step ${step}`;
        // With a third phone what one writes after a sync takes a round more to get round.
        for (const on of [a, b, old]) {
          on.online = true;
          await on.engine.sync();
          await written();
        }
        await settle(a, b, old);
        const sent = a.sent + b.sent + old.sent;
        await settle(a, b, old);
        expect(a.sent + b.sent + old.sent, `${at}: still writing`).toBe(sent);

        const held = (plan: WeekPlan) =>
          plan.batches.map((batch) => [batch.id, batch.recipeId, batch.swaps ?? {}]).sort();
        for (const on of [a, b]) {
          expect(held(planOf(on, id)), `${at}: shown`).toEqual(held(storedPlan(on, id)));
          expect(held(storedPlan(on, id)), `${at}: stored alike`).toEqual(held(storedPlan(a, id)));

          const now = on.port.getSnapshot();
          const plan = planOf(on, id);
          const inPots = (later: boolean) =>
            plan.batches
              .filter((batch) => !batch.cooked && (!later || batch.cookDate > today))
              .flatMap((batch) =>
                recipes
                  .get(batch.recipeId)!
                  .items.map((row) => batch.swaps?.[row.ingredientId] ?? row.ingredientId),
              )
              .filter(milky);
          const listed = now.list
            .filter((row) => row.source === 'plan' && row.weekPlanId === id && !row.finished)
            .flatMap((row) => (row.ingredientId && milky(row.ingredientId) ? [row.ingredientId] : []));
          for (const food of listed) expect(inPots(false), `${at}: listed`).toContain(food);
          if (now.people.every((person) => person.avoids.length === 0))
            for (const food of inPots(true)) expect(listed, `${at}: to list`).toContain(food);

          const affected = affectedMeals(now, today, true).map((one) => one.key);
          for (const meal of plan.meals) {
            const batch = meal.kind === 'batch' && plan.batches.find((one) => one.id === meal.batchId);
            if (!batch || batch.cooked) continue;
            const person = now.people.find((one) => one.id === meal.personId)!;
            const not = notFor(recipes.get(batch.recipeId)!, batch.swaps, person, now.ingredients);
            if (not.length) expect(affected, `${at}: not said`).toContain(mealKey(meal));
            if (batch.cookDate <= today) continue;
            const recipe = recipes.get(batch.recipeId)!;
            const eaters = eatersOf(batch, plan.meals, now.people);
            expect(
              storedPlan(on, id).batches.find((one) => one.id === batch.id)!.swapsFor,
              `${at}: from`,
            ).toBe(swapsPrint(batch.recipeId, eaters));
            // Both phones' data agree on yoghurt: whichever wrote, it is there exactly where needed.
            if (recipe.items.some((row) => row.ingredientId === 'yoghurt-3-5'))
              expect('yoghurt-3-5' in (batch.swaps ?? {}), `${at}: yoghurt`).toBe(
                'yoghurt-3-5' in swapsFor(recipe, eaters, ingredients),
              );
          }
        }
        // A due pot is changed by nothing but its dish, a cooking or an app from before.
        const due = new Map(
          storedPlan(a, id)
            .batches.filter((batch) => batch.cookDate <= today && !batch.cooked)
            .map((batch) => [batch.id, JSON.stringify([batch.recipeId, batch.swaps])]),
        );
        if (!hadOther)
          for (const batch of storedPlan(a, id).batches)
            if (last.has(batch.id))
              expect(JSON.stringify([batch.recipeId, batch.swaps]), `${at}: due`).toBe(last.get(batch.id));
        last = due;
        hadOther = false;
      };

      const dispatched = async (on: Phone, change: object) => {
        const opId = newId();
        await on.port.dispatch({ opId, ...change } as Parameters<Port['dispatch']>[0]);
        done.get(on)!.push(opId);
      };
      const steps: [number, (on: Phone) => Promise<void>][] = [
        [
          4,
          (on) =>
            dispatched(on, {
              kind: 'savePerson',
              id: pick([personA, personB])!,
              patch: { lactoseFree: random() < 0.6 ? { fine: [] } : undefined },
            }),
        ],
        [
          3,
          (on) => {
            const what = { ingredientId: pick(['yoghurt-3-5', 'yoghurt-3-5', 'egg', 'aubergine'])! };
            const set = random() < 0.5 ? [{ what, when: pick(['always', 'raw', 'cooked'])! }] : [];
            return dispatched(on, {
              kind: 'setAvoid',
              personId: pick([personA, personA, personB])!,
              set,
              clear: set.length ? [] : [what],
            });
          },
        ],
        [
          3,
          async (on) => {
            hadOther = true;
            const plan = planOf(on, id);
            const pot = pick(plan.batches.filter((batch) => !batch.cooked));
            if (!pot) return;
            const recipeId = pick(DISHES)!;
            const batches = plan.batches.map((batch) => {
              if (batch !== pot) return batch;
              const next = { ...batch, recipeId };
              delete next.swaps;
              return next;
            });
            await dispatched(on, { kind: 'savePlan', plan: { ...plan, batches }, chains: [] });
          },
        ],
        [
          3,
          async (on) => {
            const of = done.get(on)!.pop();
            if (!of) return;
            hadOther = true;
            await dispatch(on, { kind: 'undo', of }).catch((error: unknown) => {
              if (!(error instanceof UndoRefused)) throw error;
            });
          },
        ],
        [
          1,
          async (on) => {
            const pot = pick(
              planOf(on, id).batches.filter((batch) => !batch.cooked && batch.cookDate <= today),
            );
            if (!pot) return;
            hadOther = true;
            await cook(on, id, pot.id, 1500);
          },
        ],
        [
          2,
          async () => {
            hadOther = true;
            const pot = pick(
              old.engine
                .snapshot()
                .plans.find((p) => p.id === id)!
                .batches.filter((x) => !x.cooked),
            );
            if (!pot) return;
            const recipeId = pick(DISHES)!;
            // Sometimes without having heard of the products: then its change clears them.
            if (random() < 0.5) await old.engine.sync();
            await (old.engine as unknown as Sync).edit(newId(), (tx) =>
              tx.put('batches', pot.id, { recipeId }),
            );
          },
        ],
        [
          3,
          async (on) => {
            on.online = !on.online;
            if (on.online) await on.engine.sync();
          },
        ],
        [
          2,
          async () => {
            today = addDays(today, 1);
            await a.port.renew();
            await b.port.renew();
          },
        ],
        [4, () => check()],
      ];
      const bag = steps.flatMap(([times, run]) => Array<typeof run>(times).fill(run));

      expect(pots().length).toBeGreaterThan(3);
      for (step = 1; step <= 40; step++) {
        const on = random() < 0.5 ? a : b;
        await pick(bag)!(on);
        await written();
        for (const one of [a, b]) if (one.online) await one.engine.sync();
      }
      await check();
      await closeServed();
    }
  });
});

// The freezer ------------------------------------------------------------------

/**
 * Meat or fish that a dish of the first day takes and another dish only after its last day in the
 * fridge: bought the day before, it is to be frozen. Which food that is depends on the recipes.
 */
function meatForLater(plan: WeekPlan): Id | undefined {
  const of = (batch: Batch) => itemsForBatch(plan, batch.id, recipes, ingredients);
  const first = plan.batches.filter((batch) => batch.cookDate === START).flatMap(of);
  return first
    .map((item) => ingredients.get(item.ingredientId)!)
    .find(
      (food) =>
        food.rawAnimal &&
        food.keepsDays.frozen !== undefined &&
        plan.batches.some(
          (batch) =>
            batch.cookDate > addDays(START, food.keepsDays.closed - 1) &&
            of(batch).some((item) => item.ingredientId === food.id),
        ),
    )?.id;
}
const hasMeatForLater = (plan: WeekPlan): boolean => meatForLater(plan) !== undefined;

/** "Done shopping" for the whole week, the day before it starts. */
async function shopped(s: Served) {
  const made = await household(s, {}, {}, hasMeatForLater);
  const { a, b, id } = made;
  const rows = () => a.port.getSnapshot().list.filter((r) => r.weekPlanId === id && r.list === 'week');
  for (const row of rows()) await dispatch(a, { kind: 'checkItem', itemId: row.id, packs: row.packs });
  const done = rows();
  const items = done.map((r) => ({ id: r.id, chain: r.chain }));
  const actions = boughtActions(done, a.port.getSnapshot().ingredients, today);
  await dispatch(a, { kind: 'finishShopping', items, on: today, actions });
  await settle(a, b);
  return { ...made, food: meatForLater(planOf(a, id))! };
}

const lineOf = (on: Phone, food: Id) =>
  freezeLines(on.port.getSnapshot(), today).find((l) => l.kind === 'freeze' && l.ingredientId === food);
/** The button on the card. */
async function freeze(on: Phone, food: Id): Promise<void> {
  const line = { kind: 'freeze' as const, ingredientId: food };
  const change = storeLine(on.port.getSnapshot(), today, line, newId());
  if (typeof change === 'string') throw new Error(change);
  await on.port.dispatch(change);
}
const gramsOf = (on: Phone, food: Id, place: 'fridge' | 'freezer') =>
  on.port
    .getSnapshot()
    .stock.filter((i) => i.ingredientId === food && i.place === place)
    .reduce((sum, i) => sum + i.grams, 0);
const meatAsked = (on: Phone) =>
  on.port
    .getSnapshot()
    .list.filter((r) => r.source === 'plan' && !r.checked && !r.finished)
    .flatMap((r) =>
      on.port.getSnapshot().ingredients.get(r.ingredientId!)!.rawAnimal ? [r.ingredientId] : [],
    );
const stockOf = (on: Phone) => [...on.port.getSnapshot().stock].sort((x, y) => x.id.localeCompare(y.id));

describe('two phones and the freezer', () => {
  it('store a part as frozen once while the other phone cooks, and buy nothing again', async () => {
    const s = await serve();
    const { a, b, id, food } = await shopped(s);
    today = START;
    for (const on of [a, b]) expect(meatAsked(on)).toEqual([]);
    const { grams } = lineOf(a, food)!;
    const before = gramsOf(a, food, 'fridge');
    a.online = b.online = false;
    await freeze(a, food);
    const first = planOf(b, id).batches.filter((batch) => batch.cookDate === today);
    for (const batch of first) await cook(b, id, batch.id, 1000);
    const cooked = before - gramsOf(b, food, 'fridge');
    expect(cooked).toBeGreaterThan(0);
    await settle(a, b);
    for (const on of [a, b]) {
      expect(gramsOf(on, food, 'freezer')).toBeCloseTo(grams, 3);
      expect(gramsOf(on, food, 'fridge')).toBeCloseTo(before - grams - cooked, 3);
      expect(lineOf(on, food)).toBeUndefined();
      expect(meatAsked(on)).toEqual([]);
    }
    expect(stockOf(b)).toEqual(stockOf(a));
  });

  it('count one tap if both tap the same line', async () => {
    const s = await serve();
    const { a, b, food } = await shopped(s);
    const { grams } = lineOf(a, food)!;
    const before = gramsOf(a, food, 'fridge');
    a.online = b.online = false;
    await freeze(a, food);
    await freeze(b, food);
    await settle(a, b);
    for (const on of [a, b]) {
      expect(gramsOf(on, food, 'freezer')).toBeCloseTo(grams, 3);
      expect(gramsOf(on, food, 'fridge')).toBeCloseTo(before - grams, 3);
      expect(meatAsked(on)).toEqual([]);
    }
  });

  it.each([
    ['the same portion once', [0.2, 'x'], [0.2, 'x'], 0.2],
    ['equal portions for two dishes each', [0.2, 'x'], [0.2, 'y'], 0.4],
    ['two amounts for one dish once, the first tap', [0.2, 'x'], [0.3, 'x'], 0.2],
    ['no more than the pack holds', [0.7, 'x'], [0.7, 'y'], 1],
  ] as const)('count %s, frozen offline', async (_, first, second, together) => {
    const s = await serve();
    const { a, b, food } = await shopped(s);
    const pack = a.port.getSnapshot().stock.find((i) => i.ingredientId === food)!;
    const before = gramsOf(a, food, 'fridge');
    a.online = b.online = false;
    for (const [on, [share, dish]] of [
      [a, first],
      [b, second],
    ] as const) {
      const { lots, moves, ingredients } = on.port.getSnapshot();
      const grams = share * pack.grams;
      const split = { do: 'split' as const, lotId: pack.id, grams, place: 'freezer' as const, for: dish };
      const puts = toWrites([split], lots, moves, ingredients, newId(), today);
      if ('refused' in puts) throw new Error(puts.refused);
      await dispatch(on, { kind: 'rows', puts });
    }
    await settle(a, b);
    for (const on of [a, b]) {
      expect(gramsOf(on, food, 'freezer')).toBeCloseTo(together * pack.grams, 3);
      expect(gramsOf(on, food, 'fridge')).toBeCloseTo(before - together * pack.grams, 3);
    }
    expect(stockOf(b)).toEqual(stockOf(a));
  });

  /** "Wrong date" for the pack of the food; returns the id of the step. */
  async function typeDate(on: Phone, food: Id, useBy: string, lot?: Id): Promise<Id> {
    const { stock, lots, moves, ingredients } = on.port.getSnapshot();
    const lotId = lot ?? stock.find((i) => i.ingredientId === food)!.id;
    const puts = toWrites([{ do: 'date', lotId, useBy }], lots, moves, ingredients, newId(), today);
    if ('refused' in puts) throw new Error(puts.refused);
    const opId = newId();
    await on.port.dispatch({ opId, kind: 'rows', puts });
    return opId;
  }
  const dateOf = (on: Phone, food: Id) =>
    on.port.getSnapshot().stock.find((i) => i.ingredientId === food)!.useBy;
  const undo = (on: Phone, of: Id) => on.port.dispatch({ opId: newId(), kind: 'undo', of });

  it.each([
    ['without knowing of it', false],
    ['after seeing it', true],
  ])('keep the stricter date the other phone typed %s when one is undone', async (_, seen) => {
    const s = await serve();
    const { a, b, food } = await shopped(s);
    const later = addDays(today, 8);
    const stricter = addDays(today, 5);
    if (!seen) a.online = b.online = false;
    const mine = await typeDate(a, food, later);
    if (seen) await settle(a, b);
    await typeDate(b, food, stricter);
    a.online = b.online = false;
    await undo(a, mine);
    await settle(a, b);
    for (const on of [a, b]) expect(dateOf(on, food)).toBe(stricter);
  });

  it('count the strictest of two dates typed offline, and a later one only from who saw it', async () => {
    const s = await serve();
    const { a, b, food } = await shopped(s);
    const estimate = dateOf(a, food);
    // Later than both, so that none of the two may be left over.
    const [first, second, third] = [addDays(today, 5), addDays(today, 8), addDays(today, 9)];
    a.online = b.online = false;
    await typeDate(a, food, second);
    await typeDate(b, food, first);
    await settle(a, b);
    for (const on of [a, b]) expect(dateOf(on, food)).toBe(first);
    // Typed by somebody who saw both: it replaces them, and Undo brings them back.
    const correction = await typeDate(a, food, third);
    await settle(a, b);
    for (const on of [a, b]) expect(dateOf(on, food)).toBe(third);
    await undo(a, correction);
    await settle(a, b);
    for (const on of [a, b]) expect(dateOf(on, food)).toBe(first);
    expect(estimate).not.toBe(first);
  });

  it('keep the pack opened that was divided, also if the cooking before it is undone', async () => {
    const s = await serve();
    const { a, b, id, food } = await shopped(s);
    today = START;
    for (const on of [a, b]) await on.port.renew();
    const now = a.port.getSnapshot();
    const plan = planOf(a, id);
    const opens = (use: { lotId: Id; opens?: boolean }) =>
      use.opens && now.stock.find((i) => i.id === use.lotId)!.ingredientId === food;
    // A dish of today that opens a pack of the food.
    const batches = plan.batches
      .filter((batch) => batch.cookDate === today)
      .map((batch) => cookUses(plan, [batch.id], [], now.stock, now.recipes, now.ingredients, today))
      .find((uses) => uses[0]!.uses.some(opens))!;
    const used = batches[0]!.uses.find(opens)!;
    // The dish leaves some of the pack over.
    used.grams = 100;
    await typeDate(a, food, addDays(today, 8), used.lotId);
    // One phone cooks from the pack, the other then freezes a part of what is left.
    const cooking = newId();
    const logs = [{ batchId: batches[0]!.batchId, group: '', netGrams: 1000, potId: null, cookedOn: today }];
    await a.port.dispatch({ opId: cooking, kind: 'cookBatch', batches, logs });
    await settle(a, b);
    const { lots, moves, ingredients } = b.port.getSnapshot();
    const split = { do: 'split' as const, lotId: used.lotId, grams: 50, place: 'freezer' as const, for: 'x' };
    const puts = toWrites([split], lots, moves, ingredients, newId(), today);
    if ('refused' in puts) throw new Error(puts.refused);
    await dispatch(b, { kind: 'rows', puts });
    await settle(a, b);
    a.online = b.online = false;
    await undo(a, cooking);
    await settle(a, b);
    const opened = addDays(today, ingredients.get(food)!.keepsDays.opened);
    for (const on of [a, b]) {
      const rest = on.port.getSnapshot().stock.find((i) => i.id === used.lotId)!;
      expect(rest).toMatchObject({ opened: true, useBy: opened });
    }
  });

  it('keep the frozen food if the other phone eats the dish out meanwhile', async () => {
    const s = await serve();
    const { a, b, id, food } = await shopped(s);
    const day = lineOf(a, food)!.day!;
    const { grams } = lineOf(a, food)!;
    a.online = b.online = false;
    await freeze(a, food);
    const plan = planOf(b, id);
    const gone = new Set(plan.batches.filter((batch) => batch.cookDate === day).map((batch) => batch.id));
    const meals = plan.meals.map((m) =>
      gone.has(m.batchId!)
        ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'eatenOut' as const }
        : m,
    );
    const batches = plan.batches.filter((batch) => !gone.has(batch.id));
    const guests = plan.guests.filter((guest) => !gone.has(guest.batchId));
    await dispatch(b, { kind: 'savePlan', plan: { ...plan, meals, batches, guests }, chains: [] });
    await settle(a, b);
    for (const on of [a, b]) {
      expect(gramsOf(on, food, 'freezer')).toBeCloseTo(grams, 3);
      expect(lineOf(on, food)).toBeUndefined();
      expect(meatAsked(on)).toEqual([]);
    }
  });
});

// Any order of taps ------------------------------------------------------------

/** What was tapped, as the test saw it; from this alone it works out the strictest date. */
interface Tapped {
  lot: Id;
  what: 'opened' | 'frozen' | 'thawed';
  day: DateStr;
  op: Id;
  seq: number;
}

function history() {
  const taps: Tapped[] = [];
  /** By list row: the day of the tick. Two phones offline can both tick: the later one counts. */
  const ticked = new Map<Id, DateStr>();
  const born = new Map<Id, { from: Id; seq: number }>();
  let dates: { lot: Id; date: DateStr; op: Id }[] = [];
  let seq = 0;
  const root = (lot: Id): Id => (born.has(lot) ? root(born.get(lot)!.from) : lot);
  /** Its own, and what happened to the pack before it was divided from it. */
  const of = (lot: Id, before = Infinity): Tapped[] => {
    const from = born.get(lot);
    const own = taps.filter((t) => t.lot === lot && t.seq < before);
    return from ? [...own, ...of(from.from, Math.min(before, from.seq))] : own;
  };
  return {
    ticked,
    root,
    born: (lot: Id, from: Id) => born.set(lot, { from, seq: ++seq }),
    add: (tap: Omit<Tapped, 'seq'>) => taps.push({ ...tap, seq: ++seq }),
    packDate: (lot: Id, date: DateStr, op: Id) => dates.push({ lot: root(lot), date, op }),
    undone(op: Id) {
      for (let i = taps.length - 1; i >= 0; i--) if (taps[i]!.op === op) taps.splice(i, 1);
      dates = dates.filter((d) => d.op !== op);
    },
    /** The last day it may be eaten, and the last day it may be put into the freezer. */
    strictest(s: Snapshot, id: Id): { eat: DateStr; freeze: DateStr } {
      const lot = s.lots.find((l) => l.id === id)!;
      const keeps = s.ingredients.get(lot.ingredientId)!.keepsDays;
      const pack = root(id);
      const bought = s.lots.find((l) => l.id === pack)!;
      const typed = dates.filter((d) => d.lot === pack).map((d) => d.date);
      const closed = typed.sort().at(-1) ?? addDays(ticked.get(bought.ref)!, keeps.closed);
      const days = (what: Tapped['what']) =>
        of(id)
          .filter((t) => t.what === what)
          .map((t) => t.day)
          .sort();
      const [opened] = days('opened');
      const fridge =
        opened && addDays(opened, keeps.opened) < closed ? addDays(opened, keeps.opened) : closed;
      const frozen = days('frozen');
      const [thawed] = days('thawed');
      let eat = fridge;
      if (frozen.length && frozen[0]! > fridge) eat = fridge;
      else if (thawed) {
        const after = addDays(thawed, Math.min(2, keeps.closed));
        // Out again the day it went in: it never froze.
        const never = frozen.length > 0 && thawed <= frozen.at(-1)!;
        eat = never && fridge < after ? fridge : after;
      } else if (frozen.length && lot.place === 'freezer') eat = addDays(frozen[0]!, keeps.frozen ?? 90);
      return { eat, freeze: thawed ? '' : fridge };
    },
  };
}

type History = ReturnType<typeof history>;

const plansOf = (on: Phone) => openPlans(on.port.getSnapshot(), today);

/** What the dishes still to cook take from the stock. */
function reserved(on: Phone) {
  const s = on.port.getSnapshot();
  return plansOf(on).flatMap((plan) => {
    const others = plansOf(on).filter((p) => p.id !== plan.id);
    return allocate(plan, s.stock, s.recipes, s.ingredients, today, { open: others }).uses;
  });
}

/** Nothing is kept, planned or frozen later than the strictest date of what was tapped. */
function neverLater(on: Phone, known: History, step: string) {
  const s = on.port.getSnapshot();
  // Nor is there ever more of a pack than it held.
  const left = new Map<Id, number>();
  for (const item of s.stock)
    left.set(known.root(item.id), (left.get(known.root(item.id)) ?? 0) + item.grams);
  for (const [id, grams] of left)
    expect(grams, `${step}: ${id}`).toBeLessThanOrEqual(s.lots.find((l) => l.id === id)!.packGrams + 0.5);
  for (const item of s.stock) {
    const { eat } = known.strictest(s, item.id);
    expect(item.useBy! <= eat, `${step}: ${item.ingredientId} until ${item.useBy}, not ${eat}`).toBe(true);
  }
  for (const use of reserved(on)) {
    const { eat, freeze } = known.strictest(s, use.stockId);
    const what = `${step}: ${use.ingredientId} for ${use.date}`;
    if (use.freeze) expect(today <= freeze, `${what}, frozen after ${freeze}`).toBe(true);
    else expect(use.date <= eat, `${what}, good until ${eat}`).toBe(true);
  }
  // Meat in the freezer for today or tomorrow is said to be taken out.
  const out = freezeLines(s, today).filter((l) => l.kind === 'thaw');
  for (const use of reserved(on)) {
    const lot = s.lots.find((l) => l.id === use.stockId)!;
    const ingredient = s.ingredients.get(lot.ingredientId)!;
    if (use.freeze || use.date > addDays(today, 1) || lot.place !== 'freezer') continue;
    if (!ingredient.rawAnimal || ingredient.aisle === 'frozen') continue;
    // Put in today it has not frozen: for tomorrow it may be said tomorrow.
    if (use.date > today && lot.movedOn === today) continue;
    expect(
      out.some((l) => l.parts.some((p) => p.lotId === use.stockId)),
      `${step}: ${use.ingredientId} for ${use.date} stays in the freezer`,
    ).toBe(true);
  }
  for (const line of freezeLines(s, today)) {
    if (line.kind !== 'freeze' && line.kind !== 'spare') continue;
    for (const part of line.parts)
      expect(today <= known.strictest(s, part.lotId).freeze, `${step}: ${line.kind}`).toBe(true);
  }
}

const rawAsked = (on: Phone) =>
  on.port
    .getSnapshot()
    .list.filter((r) => r.source === 'plan' && !r.checked && !r.finished)
    .filter((r) => on.port.getSnapshot().ingredients.get(r.ingredientId!)?.rawAnimal)
    .reduce((sum, r) => sum + (r.neededGrams ?? 0), 0);

/** One tap on one phone, chosen by chance; what it did is written into `known`. */
async function randomTap(
  on: Phone,
  mine: Id[],
  known: History,
  random: () => number,
  /** Whether both phones had all taps when this one came. */
  together: boolean,
): Promise<{ what: string; listed?: boolean; meat?: boolean }> {
  const pick = <T>(all: T[]): T => all[Math.floor(random() * all.length)]!;
  const s = on.port.getSnapshot();
  const opId = newId();
  const send = (change: object) => on.port.dispatch({ opId, ...change } as Parameters<Port['dispatch']>[0]);
  /** Lots divided by this step, by the lot they came from. */
  const children = () => {
    const was = new Set(s.lots.map((l) => l.id));
    const made = on.port.getSnapshot().lots.filter((l) => !was.has(l.id) && l.fromLot !== null);
    for (const lot of made) known.born(lot.id, lot.fromLot!);
    return made;
  };
  const roll = random();

  if (roll < 0.06) {
    const open = s.list.filter((r) => r.source === 'plan' && !r.checked && !r.finished && r.ingredientId);
    if (!open.length) return { what: 'nothing' };
    const rows = random() < 0.6 ? open : [pick(open)];
    for (const row of rows) {
      await dispatch(on, { kind: 'checkItem', itemId: row.id, packs: row.packs });
      known.ticked.set(row.id, today);
    }
    return { what: 'tick' };
  }
  if (roll < 0.12) {
    const done = s.list.filter((r) => r.checked && !r.finished);
    if (!done.length) return { what: 'nothing' };
    const items = done.map((r) => ({ id: r.id, chain: r.chain }));
    const actions = boughtActions(done, s.ingredients, today);
    await send({ kind: 'finishShopping', items, on: today, actions });
    mine.push(opId);
    return { what: 'done' };
  }
  if (roll < 0.5) {
    const lines = freezeLines(s, today).filter((l) =>
      ['freeze', 'spare', 'thaw', 'past', 'dated'].includes(l.kind),
    );
    if (!lines.length) return { what: 'nothing' };
    const line = pick(lines);
    // A quiet line has only "Change date".
    const quiet = line.kind === 'dated';
    const dated = quiet || line.dates?.by === 'bought' || line.dates?.by === 'pack';
    const packDate =
      dated && (quiet || random() < 0.6) ? addDays(today, Math.floor(random() * 4) - 1) : undefined;
    const change = storeLine(s, today, line, opId, packDate);
    if (typeof change === 'string') return { what: change };
    await on.port.dispatch(change);
    mine.push(opId);
    if (packDate) {
      known.packDate(line.parts[0]!.lotId, packDate, opId);
      return { what: `pack date ${packDate}` };
    }
    if (line.kind === 'past') return { what: 'threw' };
    const made = children();
    const what = line.kind === 'thaw' ? 'thawed' : 'frozen';
    for (const lotId of new Set(line.parts.map((p) => p.lotId))) {
      const parts = made.filter((l) => l.fromLot === lotId);
      for (const part of parts) known.add({ lot: part.id, what, day: today, op: opId });
      const was = s.lots.find((l) => l.id === lotId)!.place;
      const now = on.port.getSnapshot().lots.find((l) => l.id === lotId)!.place;
      if (was !== now) known.add({ lot: lotId, what, day: today, op: opId });
      if (parts.length && !isLoose(s.ingredients.get(line.ingredientId)!))
        known.add({ lot: lotId, what: 'opened', day: today, op: opId });
    }
    const meat = what === 'frozen' && s.ingredients.get(line.ingredientId)!.rawAnimal;
    return { what: line.kind, listed: true, meat };
  }
  if (roll < 0.72) {
    const plan = s.plans.find((p) => p.batches.some((b) => !b.cooked));
    if (!plan) return { what: 'nothing' };
    const open = plan.batches.filter((b) => !b.cooked).sort((x, y) => x.cookDate.localeCompare(y.cookDate));
    // Mostly the next one, early or late; now and then any.
    const batch = random() < 0.7 ? open[0]! : pick(open);
    const cookedOn = batch.cookDate < today ? batch.cookDate : today;
    const { stock, recipes, ingredients, lots } = s;
    const others = s.plans.filter((p) => p.id !== plan.id);
    const batches = cookUses(plan, [batch.id], others, stock, recipes, ingredients, today, {
      on: cookedOn,
      lots,
    });
    for (const use of batches[0]!.uses) {
      const { eat } = known.strictest(s, use.lotId);
      // A phone that was offline does not know the other one's taps yet.
      if (together) expect(cookedOn <= eat, `cooked on ${cookedOn}, good until ${eat}`).toBe(true);
    }
    const logs = [{ batchId: batch.id, group: null, cookedOn, netGrams: null, potId: null }];
    await send({ kind: 'cookBatch', batches, logs });
    mine.push(opId);
    for (const use of batches[0]!.uses.filter((u) => u.opens)) {
      const frozen = s.lots.find((l) => l.id === use.lotId)!.place === 'freezer';
      known.add({ lot: use.lotId, what: frozen ? 'thawed' : 'opened', day: cookedOn, op: opId });
    }
    return { what: `cook ${batch.cookDate}` };
  }
  if (roll < 0.86 && mine.length) {
    // Mostly the last one, as the bar offers it.
    const of = random() < 0.7 ? mine.at(-1)! : pick(mine);
    const done = await send({ kind: 'undo', of }).then(
      () => true,
      () => false,
    );
    if (done) known.undone(of);
    mine.splice(mine.indexOf(of), 1);
    return { what: done ? 'undo' : 'undo refused' };
  }
  today = addDays(today, 1);
  return { what: 'next day' };
}

describe('two phones and any order of taps', () => {
  it('never keep, plan or freeze food later than its strictest date, nor list what is reserved', async () => {
    const done = new Map<string, number>();
    for (let seed = 1; seed <= runs(10); seed++) {
      const random = rng(seed);
      seededIds(seed);
      let n = 0;
      told = () => `seed ${seed}, step ${n}`;
      const s = await serve();
      const { a, b } = await household(s, {}, {}, hasMeatForLater);
      const known = history();
      const mine = new Map([a, b].map((on) => [on, [] as Id[]]));
      // The phones have the same data, and no clock of theirs is behind.
      let together = true;
      // The week's food is ticked; "Done shopping" comes on the same day or later.
      for (const row of a.port.getSnapshot().list.filter((r) => r.source === 'plan' && r.list === 'week')) {
        await dispatch(a, { kind: 'checkItem', itemId: row.id, packs: row.packs });
        known.ticked.set(row.id, today);
      }
      if (random() < 0.5) today = addDays(today, 1);
      const done0 = a.port.getSnapshot().list.filter((r) => r.checked);
      const items = done0.map((r) => ({ id: r.id, chain: r.chain }));
      const actions = boughtActions(done0, a.port.getSnapshot().ingredients, today);
      await dispatch(a, { kind: 'finishShopping', items, on: today, actions });
      await settle(a, b);
      for (const one of [a, b]) neverLater(one, known, 'bought');
      for (; n < 40 && today < addDays(START, 8); n++) {
        const on = random() < 0.5 ? a : b;
        const asked = rawAsked(on);
        const tapped = await randomTap(on, mine.get(on)!, known, random, together);
        const step = `${on === a ? 'a' : 'b'}: ${tapped.what} on ${today}`;
        done.set(tapped.what.split(' ')[0]!, (done.get(tapped.what.split(' ')[0]!) ?? 0) + 1);
        if (tapped.meat) done.set('meat', (done.get('meat') ?? 0) + 1);
        // What was frozen or thawed for a dish is not asked for again.
        if (tapped.listed && together)
          expect(rawAsked(on), `${step}: listed again`).toBeLessThanOrEqual(asked + 1);
        // Offline now and then: the taps of both are put together later.
        together = random() < 0.7;
        if (together) {
          await settle(a, b);
          for (const one of [a, b]) neverLater(one, known, step);
        } else a.online = b.online = false;
      }
      await settle(a, b);
      for (const one of [a, b]) neverLater(one, known, 'end');
      expect(stockOf(b)).toEqual(stockOf(a));
    }
    told = null;
    for (const what of ['tick', 'done', 'freeze', 'meat', 'thaw', 'threw', 'pack', 'cook', 'undo'])
      expect(done.get(what) ?? 0, `${what}: ${JSON.stringify([...done])}`).toBeGreaterThan(0);
  }, 590_000);
});

// Every value the server checks ------------------------------------------------

/** Every column a migration checks, and what keeps what the app writes within. */
const CHECKED: Record<string, string> = {
  'avoids.kind': 'the type',
  'avoids.when': 'the type',
  'batches.scale': 'solve, eatOut and buildWeek, tried below',
  'batches.swaps': '`swapsFor`, tried below',
  'batches.swaps_for': '`swapsPrint`, tried below',
  'batches.ordinary': 'foods of the catalogue, never empty, each once (`ordinary.ts`)',
  'chains.reader': 'the type',
  'cook_logs.cooking': '`cookingOf`, from a plan the server has taken, tried with the cooking below',
  'cook_logs.net_g': 'the scale reading must be above the pot',
  'exclusions.kind': 'the type',
  'exclusions.ref': '`lactose` is written as the answer about milk',
  'guest_meals.servings': 'the steppers start at 0',
  'household_items.grams': 'not written yet',
  'household_items.level': 'not written yet',
  'household_items.made_of': 'not written yet',
  'household_items.place': 'not written yet',
  'list_items.list': 'the type',
  'list_items.source': 'the type',
  'manual_coverage.status': 'not written yet',
  'manual_offers.condition': 'not written yet',
  'manual_offers.source': 'not written yet',
  'match_decisions.verdict': 'not written yet',
  'meals.kind': 'the type',
  'meals.share': '`saveWeek` clamps it to 0 to 1, tried below',
  'meals.slot': 'the type',
  'guest_meals.slot': 'the type',
  'offer_coverage.status': 'the server',
  'offer_sources.state': 'the server',
  'offers.condition': 'the server',
  'people.language': 'the type',
  'people.milk': 'the type',
  'people.milk_fine': 'the type, ticked once each',
  'people.position': 'set up by the server’s owner and the first start',
  'pots.empty_g': 'the forms ask for more than 0',
  'price_points.source': 'not written yet',
  'receipt_lines.kind': 'not written yet',
  'receipt_lines.price_from': 'not written yet',
  'receipts.state': 'not written yet',
  'stock_lots.origin': 'the type',
  'stock_lots.pack_grams': 'packs have a size above 0, tried below',
  'stock_lots.place': 'the type',
  'stock_lots.use_by_for': 'the type',
  'stock_moves.grams': 'packs and `allocate`, tried below',
  'stock_moves.kind': 'the type',
  'target_notes.answer': 'not written yet',
  'usual_meals.servings': 'the stepper starts at a quarter',
  'usual_meals.slot': 'the type',
  'weight_entries.kg': 'not written yet',
  'weight_goals.goal': 'not written yet',
  'ratings.value': 'not written yet',
};

describe('what the app writes', () => {
  it('has someone looking after every column the server checks', async () => {
    const s = await serve();
    const found = await asOwner(s.w.db, () =>
      rows<{ name: string }>(
        s.w.db,
        `select distinct c.conrelid::regclass::text || '.' || a.attname as name
         from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
         where c.contype = 'c' and c.connamespace = 'public'::regnamespace`,
      ),
    );
    expect(found.map((f) => f.name.replaceAll('"', '')).sort()).toEqual(Object.keys(CHECKED).sort());
  });

  it('is taken by the server, over random weeks', async () => {
    seededIds(0);
    const s = await serve();
    today = addDays(WEEK_START, -1);
    const a = await phone(s, 'person-a');
    const ids: Record<string, Id> = { 'person-a': personA, 'person-b': personB };

    for (let seed = 1; seed <= runs(30); seed++) {
      // A history uses the phone of the one before it: its ids follow from all before it.
      seededIds(seed);
      told = () => `seed ${seed}`;
      const random = rng(seed);
      const pick = <T>(all: readonly T[]): T | undefined => all[Math.floor(random() * all.length)];
      const input = randomInput(seed);
      // Every third household has somebody lactose-free, so that saved swaps reach the server too.
      const milk = seed % 3 === 0 ? { lactoseFree: { fine: [] } } : {};
      const people = input.people.map((p, at): Person => ({ ...p, id: ids[p.id]!, ...(at === 0 && milk) }));
      const meals = input.keep.meals.map((m) => ({ ...m, personId: ids[m.personId]! }));
      today = input.today;
      for (const { id, dailyKcal, proteinMinG, bufferKcal, slotShares, lactoseFree } of people)
        await dispatch(a, {
          kind: 'savePerson',
          id,
          // Given even when empty: the sample's first person is lactose-free.
          patch: { dailyKcal, proteinMinG, bufferKcal, slotShares, lactoseFree },
        });
      // What a screen wrote itself is not taken for more than a pot holds. Not asked after eating
      // out: `eatOut` may move guests to a pot without sizing it anew, which the port then does.
      const untouched = (step: string) =>
        expect(a.port.getSnapshot().plans, step).toBe(a.engine.snapshot().plans);

      // Ids from the seed, so that a run can be repeated.
      const id = uuidV5(personA, `week ${seed}`);
      const built = buildWeek({ ...input, id, people, keep: { batches: [], meals } });
      const week = 'plan' in built ? built.plan : built.closest;
      await dispatch(a, { kind: 'savePlan', plan: week, chains: [] });
      untouched('built');

      today = addDays(WEEK_START, Math.floor(random() * 3));
      const toCome = () => planOf(a, id).meals.filter((m) => m.kind === 'batch' && m.date >= today);
      const guest = pick(toCome());
      if (guest) await guests(a, id, guest, 1 + Math.floor(random() * 6));
      untouched('guests');

      const out = pick(toCome());
      if (out) {
        const plan = planOf(a, id);
        const ctx = context(a.port.getSnapshot(), today, plan);
        const as = random() < 0.5 ? 'eatenOut' : 'skipped';
        const { options } = eatOut(plan, [out.personId], out.date, [out.slot], as, {}, ctx);
        await dispatch(a, { kind: 'savePlan', plan: pick(options)!.plan, chains: [] });
      }

      const open_ = a.port
        .getSnapshot()
        .list.filter((row) => row.source === 'plan' && !row.checked && !row.finished);
      for (const row of open_.filter(() => random() < 0.7).slice(0, 12))
        await dispatch(a, { kind: 'checkItem', itemId: row.id, packs: row.packs });
      const s_ = a.port.getSnapshot();
      const ticked = s_.list.filter((row) => row.checked && !row.finished);
      const actions = boughtActions(ticked, s_.ingredients, today);
      const items = ticked.map((row) => ({ id: row.id, chain: null }));
      await dispatch(a, { kind: 'finishShopping', items, on: today, actions });

      const next = pick(planOf(a, id).batches.filter((batch) => !batch.cooked));
      if (next) await cook(a, id, next.id, 100 + Math.floor(random() * 1500));
      untouched('cooked');

      // Eating out once a pot is cooked: its amount stays.
      const late = pick(toCome());
      if (late) {
        const plan = planOf(a, id);
        const ctx = context(a.port.getSnapshot(), today, plan);
        const { options } = eatOut(plan, [late.personId], late.date, [late.slot], 'eatenOut', {}, ctx);
        await dispatch(a, { kind: 'savePlan', plan: pick(options)!.plan, chains: [] });
      }

      await a.engine.sync();
      await written();
      expect(a.refused).toEqual([]);
      expect(a.engine.state().unsent).toBe(0);
    }
    told = null;

    // Each of the values worked out by the app was there.
    const server = (await contents(s.w.db, s.w.home)) as Record<string, Record<string, unknown>[]>;
    const some = (table: string, column: string) =>
      server[table]!.filter((row) => row[column] !== null).length;
    for (const column of [
      'batches.scale',
      'batches.swaps',
      'batches.swaps_for',
      'meals.share',
      'guest_meals.servings',
      'stock_lots.pack_grams',
      'stock_moves.grams',
      'cook_logs.net_g',
      'cook_logs.cooking',
    ]) {
      const [table, name] = column.split('.');
      expect(some(table!, name!), column).toBeGreaterThan(5);
    }
  });
});

// One pot cooked on both phones ------------------------------------------------

describe('two phones and one pot that both cook offline', () => {
  /** "Mark as cooked"; returns the id of the step. */
  async function mark(on: Phone, id: Id, batchId: Id): Promise<Id> {
    const s = on.port.getSnapshot();
    const plan = planOf(on, id);
    const { stock, recipes, ingredients, lots } = s;
    const batches = cookUses(plan, [batchId], [], stock, recipes, ingredients, today, { lots });
    const logs = [{ batchId, group: null, cookedOn: today, netGrams: 1000, potId: null }];
    const opId = newId();
    await on.port.dispatch({ opId, kind: 'cookBatch', batches, logs });
    return opId;
  }
  const take = (on: Phone, of: Id) => on.port.dispatch({ opId: newId(), kind: 'undo', of });

  /** The pot with the meat, on the day it is cooked; `frozen`: its meat waits in the freezer. */
  async function cooking(frozen: boolean) {
    const s = await serve();
    const made = await shopped(s);
    const { a, b, id, food } = made;
    let day = START;
    if (frozen) {
      day = lineOf(a, food)!.day!;
      // Whole packs, so that the cooking leaves some of one.
      const { stock, lots, moves, ingredients } = a.port.getSnapshot();
      const packs = stock.filter((item) => item.ingredientId === food && item.place === 'fridge');
      const move = packs.map((item) => ({ do: 'move' as const, lotId: item.id, place: 'freezer' as const }));
      const puts = toWrites(move, lots, moves, ingredients, newId(), today);
      if ('refused' in puts) throw new Error(puts.refused);
      await dispatch(a, { kind: 'rows', puts });
      await settle(a, b);
    }
    today = day;
    for (const on of [a, b]) await on.port.renew();
    const plan = planOf(a, id);
    const pot = plan.batches.find(
      (batch) =>
        batch.cookDate === day &&
        itemsForBatch(plan, batch.id, a.port.getSnapshot().recipes, a.port.getSnapshot().ingredients).some(
          (item) => item.ingredientId === food,
        ),
    )!;
    /** What both show of the pot and of the food, which must be the same. */
    const seen = (on: Phone) => ({
      cooked: planOf(on, id).batches.find((batch) => batch.id === pot.id)!.cooked === true,
      stock: on.port
        .getSnapshot()
        .stock.filter((item) => item.ingredientId === food)
        .map((item) => `${Math.round(item.grams)} ${item.place}${item.thawed ? ' thawed' : ''} ${item.useBy}`)
        .sort(),
      logs: on.port
        .getSnapshot()
        .cookLogs.filter((log) => log.batchId === pot.id)
        .map((log) => `${log.cookedOn} ${log.netGrams}`),
    });
    return { a, b, id, food, pot: pot.id, seen };
  }

  it.each([
    ['from the fridge', false],
    ['from the freezer', true],
  ])('keeps it cooked and the food used once while one of the two stands, %s', async (_, frozen) => {
    for (const undoer of [0, 1]) {
      const { a, b, id, pot, seen } = await cooking(frozen);
      const before = seen(a);
      a.online = b.online = false;
      const steps = [await mark(a, id, pot), await mark(b, id, pot)];
      const cooked = seen(a);
      expect(cooked).not.toEqual(before);
      expect(seen(b)).toEqual(cooked);
      await take([a, b][undoer]!, steps[undoer]!);
      await settle(a, b);
      for (const on of [a, b]) expect(seen(on), `phone ${undoer} undid`).toEqual(cooked);
    }
  });

  it('stays cooked when one phone takes its cooking back after both have synced', async () => {
    for (const undoer of [0, 1]) {
      const { a, b, id, pot, seen } = await cooking(true);
      a.online = b.online = false;
      const steps = [await mark(a, id, pot), await mark(b, id, pot)];
      const cooked = seen(a);
      await settle(a, b);
      // Refused where the other one's cooking has been written over this one: then both stand.
      await take([a, b][undoer]!, steps[undoer]!).catch((error: unknown) => {
        expect(error).toBeInstanceOf(UndoRefused);
      });
      await settle(a, b);
      for (const on of [a, b]) expect(seen(on), `phone ${undoer} undid`).toEqual(cooked);
    }
  });

  it.each([
    ['from the fridge', false],
    ['from the freezer', true],
  ])('leaves it open and the food unused once both are undone, %s', async (_, frozen) => {
    const { a, b, id, pot, seen } = await cooking(frozen);
    const before = seen(a);
    a.online = b.online = false;
    const steps = [await mark(a, id, pot), await mark(b, id, pot)];
    await take(a, steps[0]!);
    await take(b, steps[1]!);
    await settle(a, b);
    for (const on of [a, b]) expect(seen(on)).toEqual(before);
  });

  /** All that is shown of the pot: dish, products, who got how much, food and weights. */
  function shownOf(of: Awaited<ReturnType<typeof cooking>>, on: Phone) {
    const plan = planOf(on, of.id);
    const without = plan.meals
      .filter((m) => m.batchId === of.pot)
      .map((m) => `${m.personId} ${m.date} ${m.slot} ${m.without ?? ''}`)
      .sort();
    const pot = { ...plan.batches.find((batch) => batch.id === of.pot)! };
    delete pot.marked;
    return { ...of.seen(on), pot, without, amounts: amounts(plan, of.pot) };
  }

  it('shows the cooking written last, with its food only, and the other one once that is undone', async () => {
    const of = await cooking(false);
    const { a, b, id, pot } = of;
    a.online = b.online = false;
    await mark(a, id, pot);
    const ofA = shownOf(of, a);
    await guests(b, id, sittings(planOf(b, id), pot)[0]!, 3);
    const later = await mark(b, id, pot);
    const ofB = shownOf(of, b);
    expect(ofB.stock).not.toEqual(ofA.stock);
    expect(ofB.amounts.asked).toBeLessThan(1 + 1e-6);
    await settle(a, b);
    for (const on of [a, b]) expect(shownOf(of, on)).toEqual(ofB);
    await take(b, later);
    await settle(a, b);
    // The guests the other phone invited stay. The pot of that cooking has nothing for them, and says so.
    const sitting = `${planOf(a, id).guests[0]!.date}|${planOf(a, id).guests[0]!.slot}`;
    const told = { ...ofA, pot: { ...ofA.pot, short: [sitting], invited: { [sitting]: 3 } } };
    for (const on of [a, b]) expect(shownOf(of, on)).toEqual(told);
  });

  it('keeps the dish and the products of the cooking that stands, whatever the other phone did', async () => {
    // The ids pick the pot. With these it is one that is then swapped for a dish of more servings.
    seededIds(1);
    const of = await cooking(false);
    const { a, b, id, pot } = of;
    a.online = b.online = false;
    const step = await mark(a, id, pot);
    await mark(b, id, pot);
    const ofB = shownOf(of, b);
    await take(a, step);
    // Nobody here knows of the other cooking: a new answer about milk, then another dish.
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: [] } } });
    const plan = planOf(a, id);
    const meal = plan.meals.find((m) => m.batchId === pot && m.date === today)!;
    const snapshot = a.port.getSnapshot();
    const key = mealKey(meal);
    const [other] = swapCandidates({ snapshot, plan, mealKey: key, today }).candidates;
    await dispatch(a, { kind: 'savePlan', plan: other!.plan, chains: [] });
    expect(planOf(a, id).batches.find((batch) => batch.id === pot)!.recipeId).not.toBe(ofB.pot.recipeId);
    await settle(a, b);
    for (const on of [a, b]) expect(shownOf(of, on)).toEqual(ofB);
  });

  it.each([
    ['the one who undoes first takes back first', [0, 1]],
    ['the other one first', [1, 0]],
  ])('can be undone by both after they have synced, %s', async (_, order) => {
    const of = await cooking(true);
    const { a, b, id, pot, seen } = of;
    const before = seen(a);
    a.online = b.online = false;
    const steps = [await mark(a, id, pot), await mark(b, id, pot)];
    await settle(a, b);
    for (const at of order) {
      await take([a, b][at]!, steps[at]!);
      await settle(a, b);
    }
    for (const on of [a, b]) expect(seen(on)).toEqual({ ...before, logs: [] });
  });

  it('can be taken back by whoever sees it cooked, and brought back by Undo', async () => {
    const of = await cooking(false);
    const { a, b, id, pot, seen } = of;
    const before = seen(a);
    await mark(a, id, pot);
    await settle(a, b);
    const cooked = shownOf(of, b);
    const opId = newId();
    await b.port.dispatch({ opId, kind: 'uncook', batchId: pot });
    await settle(b, a);
    for (const on of [a, b]) expect(seen(on)).toEqual(before);
    await take(b, opId);
    await settle(b, a);
    for (const on of [a, b]) expect(shownOf(of, on)).toEqual(cooked);
  });

  it('keeps what one phone weighed later when the other takes its cooking back', async () => {
    const of = await cooking(false);
    const { a, b, id, pot, seen } = of;
    a.online = b.online = false;
    const step = await mark(a, id, pot);
    await mark(b, id, pot);
    // As the weighing page does it.
    const row = { batchId: pot, group: null };
    const patch = { ...row, cookedOn: today, netG: 1300, potId: null };
    await dispatch(b, { kind: 'rows', puts: [{ table: 'cook_logs', id: rowId('cook_logs', row), patch }] });
    await take(a, step);
    await settle(a, b);
    for (const on of [a, b]) expect(seen(on).logs).toEqual([`${today} 1300`]);
  });

  it('keeps the weight from one phone when the other marks without weighing', async () => {
    const { a, b, id, pot, seen } = await cooking(false);
    a.online = b.online = false;
    await mark(a, id, pot);
    const s = b.port.getSnapshot();
    const plan = planOf(b, id);
    const batches = cookUses(plan, [pot], [], s.stock, s.recipes, s.ingredients, today, { lots: s.lots });
    const logs = [{ batchId: pot, group: null, cookedOn: today, netGrams: null, potId: null }];
    await dispatch(b, { kind: 'cookBatch', batches, logs });
    await settle(a, b);
    for (const on of [a, b]) expect(seen(on).logs).toEqual([`${today} 1000`]);
  });

  it('leaves out what the standing cooking left out, whoever undoes the other one', async () => {
    const of = await cooking(false);
    const { a, b, id, pot } = of;
    const meal = planOf(a, id).meals.find((m) => m.kind === 'batch' && m.batchId !== pot)!;
    const skip = [{ planId: id, meal: mealKey(meal) }];
    const markAndSkip = async (on: Phone) => {
      const s = on.port.getSnapshot();
      const plan = planOf(on, id);
      const batches = cookUses(plan, [pot], [], s.stock, s.recipes, s.ingredients, today, { lots: s.lots });
      const logs = [{ batchId: pot, group: null, cookedOn: today, netGrams: 1000, potId: null }];
      const opId = newId();
      await on.port.dispatch({ opId, kind: 'cookBatch', batches, logs, skip });
      return opId;
    };
    const kind = (on: Phone) => planOf(on, id).meals.find((m) => mealKey(m) === mealKey(meal))!.kind;
    a.online = b.online = false;
    const steps = [await markAndSkip(a), await markAndSkip(b)];
    // The later one: its Undo puts the row back over what the other one wrote.
    await take(b, steps[1]!);
    await settle(a, b);
    for (const on of [a, b]) expect(kind(on)).toBe('skipped');
    await take(a, steps[0]!);
    await settle(a, b);
    for (const on of [a, b]) expect(kind(on)).toBe('batch');
  });

  it('keeps what a cooking showed when the other phone adds guests to the pot meanwhile', async () => {
    const of = await cooking(false);
    const { a, b, id, pot } = of;
    a.online = b.online = false;
    await guests(b, id, sittings(planOf(b, id), pot)[0]!, 3);
    await mark(a, id, pot);
    const { stock, logs, without, amounts: shared } = shownOf(of, a);
    await settle(a, b);
    for (const on of [a, b]) {
      expect(shownOf(of, on)).toMatchObject({ stock, logs, without, amounts: shared });
      const wrong = on.port.getSnapshot().problems[id]!.filter((problem) => problem.batchId === pot);
      expect(wrong.map((problem) => problem.code)).toContain('sharesWrong');
    }
  });

  it('keeps the amounts of a cooked pot when the week is solved again on that day', async () => {
    const of = await cooking(false);
    const { a, id, pot } = of;
    await mark(a, id, pot);
    const shown = amounts(planOf(a, id), pot);
    await dispatch(a, target(personA, 3200));
    const s = a.port.getSnapshot();
    const solver = createPortioner(s.planningPeople, s.recipes, s.ingredients);
    const solved = solver.solve(planOf(a, id), { from: today }).plan;
    expect(amounts(solved, pot)).toEqual(shown);
  });

  /** What both show of the meals of the pot: who ate of it. */
  const ate = (of: Awaited<ReturnType<typeof cooking>>, on: Phone, keys: string[]) =>
    planOf(on, of.id)
      .meals.filter((m) => keys.includes(mealKey(m)))
      .map((m) => `${m.kind} ${m.batchId === of.pot} ${(m.share ?? 0) > 0}`);
  /** The meals of the pot, and "Not quite" for it. */
  function notQuite(of: Awaited<ReturnType<typeof cooking>>, on: Phone) {
    const keys = planOf(on, of.id)
      .meals.filter((m) => m.batchId === of.pot)
      .map(mealKey);
    const skip = keys.map((meal) => ({ planId: of.id, meal }));
    return { keys, say: () => dispatch(on, { kind: 'cookBatch', batches: [], logs: [], skip }) };
  }

  it.each([
    ['"Not quite" first', true],
    ['"Yes" first', false],
  ])('keeps the meals eaten where one phone says "Yes" and the other "Not quite", %s', async (_, first) => {
    const of = await cooking(false);
    const { a, b, id, pot, seen } = of;
    a.online = b.online = false;
    const { keys, say } = notQuite(of, a);
    if (first) await say();
    const step = await mark(b, id, pot);
    if (!first) await say();
    const eaten = ate(of, b, keys);
    expect(eaten).toContain('batch true true');
    await settle(a, b);
    for (const on of [a, b]) {
      expect(ate(of, on, keys)).toEqual(eaten);
      expect(seen(on).cooked).toBe(true);
    }
    // The "Yes" taken back: what the other one said holds again.
    await take(b, step);
    await settle(a, b);
    for (const on of [a, b])
      expect(ate(of, on, keys).every((line) => line === 'skipped false false')).toBe(true);
  });

  // Who says "Not quite", who says "Yes" after seeing it, and which of the "Yes" goes back first.
  const answers: [string[], string[]][] = [['a'], ['b'], ['a', 'b']].flatMap((not) =>
    [['a'], ['b'], ['a', 'b'], ['b', 'a']].map((yes): [string[], string[]] => [not, yes]),
  );
  it('gives back by Undo exactly what was there, for every order of the answers', async () => {
    for (const [not, yes] of answers) {
      const at = `"Not quite" by ${not.join()}, "Yes" by ${yes.join()}`;
      const of = await cooking(false);
      const { a, b, id, pot, seen } = of;
      // The day after: the card asks about the pot.
      today = addDays(today, 1);
      for (const on of [a, b]) await on.port.renew();
      await settle(a, b);
      const named = (name: string) => (name === 'a' ? a : b);
      const all = (on: Phone) => ({
        ...seen(on),
        plan: planOf(on, id),
        asks: unmarked(on.port.getSnapshot(), today).map((u) => u.batch.id),
      });
      const both = async (state: ReturnType<typeof all>, what: string) => {
        await settle(a, b);
        for (const on of [a, b]) expect(all(on), `${at}: ${what}`).toEqual(state);
      };
      const before = all(a);
      expect(before.asks, at).toContain(pot);

      a.online = b.online = false;
      const nots: [Phone, Id][] = [];
      for (const name of not) {
        const opId = newId();
        const skip = unmarked(named(name).port.getSnapshot(), today)
          .find((u) => u.batch.id === pot)!
          .past.map((meal) => ({ planId: id, meal }));
        await named(name).port.dispatch({ opId, kind: 'cookBatch', batches: [], logs: [], skip });
        nots.push([named(name), opId]);
      }
      a.online = b.online = true;
      await settle(a, b);
      const said = all(a);
      expect(said, at).not.toEqual(before);
      expect(said.asks, at).not.toContain(pot);

      // Said twice over on each side: taken back, said again, taken back again.
      for (const round of [1, 2]) {
        a.online = b.online = false;
        const steps: [Phone, Id][] = [];
        for (const name of yes) steps.push([named(name), await mark(named(name), id, pot)]);
        a.online = b.online = true;
        await settle(a, b);
        expect(all(a).cooked, at).toBe(true);
        for (const [on, step] of steps) {
          await take(on, step);
          await settle(a, b);
        }
        await both(said, `"Yes" taken back, round ${round}`);
      }
      // And then what was said first: as if nobody had answered.
      for (const [on, step] of nots) await take(on, step);
      await both(before, '"Not quite" taken back too');
      await closeServed();
    }
  });

  it('lets a pot be cooked after all, by who saw "Not quite", with everybody eating of it', async () => {
    const of = await cooking(false);
    const { a, b, id, pot } = of;
    const { keys, say } = notQuite(of, a);
    const eaten = ate(of, a, keys);
    await say();
    await settle(a, b);
    for (const on of [a, b]) expect(ate(of, on, keys).join()).not.toContain('batch');
    await mark(b, id, pot);
    await settle(a, b);
    for (const on of [a, b]) {
      expect(ate(of, on, keys)).toEqual(eaten);
      // Their amounts are in the record of the cooking, so the planner takes them as given.
      const { marked } = planOf(on, id).batches.find((batch) => batch.id === pot)!;
      expect([...marked!].sort()).toEqual([...keys].sort());
    }
  });

  it('leaves what a person said about their own meal, whatever is said of the pot', async () => {
    const of = await cooking(false);
    const { a, b, id } = of;
    a.online = b.online = false;
    const { keys, say } = notQuite(of, b);
    const plan = planOf(a, id);
    const meals = plan.meals.map((m) =>
      mealKey(m) === keys[0]
        ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'eatenOut' as const }
        : m,
    );
    await dispatch(a, { kind: 'savePlan', plan: { ...plan, meals }, chains: [] });
    await written();
    await say();
    await settle(a, b);
    for (const on of [a, b])
      expect(planOf(on, id).meals.find((m) => mealKey(m) === keys[0])!.kind).toBe('eatenOut');
  });

  it('saves with the week what was entered, not what a cooked pot shows of it', async () => {
    const of = await cooking(false);
    const { a, b, id, pot } = of;
    await mark(a, id, pot);
    const shares = amounts(planOf(a, id), pot).shares;
    // More guests than the pot has left: shown with what is left, entered as six.
    await guests(a, id, sittings(planOf(a, id), pot)[0]!, 6);
    expect(planOf(a, id).guests.find((g) => g.batchId === pot)!.servings).toBeLessThan(6);
    await dispatch(a, { kind: 'savePlan', plan: planOf(a, id), chains: [] });
    await dispatch(a, { kind: 'uncook', batchId: pot });
    await settle(a, b);
    for (const on of [a, b]) {
      // As stored: the open pot is over-asked now, and the screens work out new amounts for it.
      const stored = storedPlan(on, id);
      expect(stored.guests.find((g) => g.batchId === pot)!.servings).toBe(6);
      expect(amounts(stored, pot).shares).toEqual(shares);
      const codes = on.port.getSnapshot().problems[id]!.map((problem) => problem.code);
      expect(codes).not.toContain('badInput');
    }
  });

  it('shows what was weighed before the other phone marked the pot too', async () => {
    const { a, b, id, pot, seen } = await cooking(false);
    a.online = b.online = false;
    const unweighed = async (on: Phone) => {
      const s = on.port.getSnapshot();
      const plan = planOf(on, id);
      const batches = cookUses(plan, [pot], [], s.stock, s.recipes, s.ingredients, today, { lots: s.lots });
      const logs = [{ batchId: pot, group: null, cookedOn: today, netGrams: null, potId: null }];
      await dispatch(on, { kind: 'cookBatch', batches, logs });
      await written();
    };
    await unweighed(a);
    const row = { batchId: pot, group: null };
    const patch = { ...row, cookedOn: today, netG: 1300, potId: null };
    await dispatch(a, { kind: 'rows', puts: [{ table: 'cook_logs', id: rowId('cook_logs', row), patch }] });
    await written();
    await unweighed(b);
    await settle(a, b);
    for (const on of [a, b]) expect(seen(on).logs).toEqual([`${today} 1300`]);
  });

  it('counts the cooking of an app from before, also where the new one is taken back', async () => {
    const of = await cooking(false);
    const { a, b, id, pot, seen } = of;
    const before = seen(a);
    a.online = b.online = false;
    // As an app from before stores it: the day on the pot, and the food used.
    const s = b.port.getSnapshot();
    const plan = planOf(b, id);
    const uses = cookUses(plan, [pot], [], s.stock, s.recipes, s.ingredients, today, { lots: s.lots })[0]!
      .uses;
    const writes = toWrites(
      [{ do: 'cook', batchId: pot, uses }],
      s.lots,
      s.moves,
      s.ingredients,
      newId(),
      today,
    );
    if ('refused' in writes) throw new Error(writes.refused);
    const puts = [...writes, { table: 'batches', id: pot, patch: { cookedOn: today } }];
    await dispatch(b, { kind: 'rows', puts });
    const older = seen(b);
    expect(older.cooked).toBe(true);
    expect(older.stock).not.toEqual(before.stock);
    const step = await mark(a, id, pot);
    await settle(a, b);
    await take(a, step);
    await settle(a, b);
    for (const on of [a, b]) expect(seen(on)).toEqual(older);
    // "Not cooked after all" takes that back too, with its food.
    await dispatch(a, { kind: 'uncook', batchId: pot });
    await settle(a, b);
    for (const on of [a, b]) expect(seen(on)).toEqual(before);
  });

  it('writes nothing where a cooked pot is only looked at', async () => {
    const { a, b, id, pot } = await cooking(false);
    a.online = b.online = false;
    await guests(b, id, sittings(planOf(b, id), pot)[0]!, 3);
    await mark(a, id, pot);
    await settle(a, b);
    const sent = a.sent + b.sent;
    for (const on of [a, b]) await on.port.renew();
    await settle(a, b);
    expect(a.sent + b.sent).toBe(sent);
  });
});

describe('two phones, and pots cooked, answered about and taken back in any order', () => {
  it('keep every eaten meal and every entered guest, and say who got nothing', async () => {
    const done = new Map<string, number>();
    const count = (what: string) => done.set(what, (done.get(what) ?? 0) + 1);
    // Each some seconds: CI is to stay quick. To hunt for longer, or to run one history again, the
    // environment can name the first seed, how many there are, and what is added for the ids.
    const from = Number(import.meta.env['SIM_FROM'] ?? 1);
    const added = Number(import.meta.env['SIM_IDS'] ?? 0);
    const to = from + Number(import.meta.env['SIM_N'] ?? runs(3));
    for (let seed = from; seed < to; seed++) {
      seededIds(seed + added);
      let n = 0;
      told = () => `seed ${seed}, ids ${seed + added}, step ${n}`;
      const random = rng(seed);
      const pick = <T>(all: readonly T[]): T | undefined => all[Math.floor(random() * all.length)];
      const s = await serve();
      const { a, b, id } = await household(s);
      today = addDays(START, 2);
      for (const on of [a, b]) await on.port.renew();
      await settle(a, b);
      const potOf = new Map(
        planOf(a, id)
          .meals.filter((m) => m.kind === 'batch')
          .map((m) => [mealKey(m), m.batchId!]),
      );
      const steps = new Map([a, b].map((on) => [on, [] as Id[]]));
      /** Every pot gets this many guests, so that both phones enter the same. */
      const GUESTS = 5;

      const check = async (at: string) => {
        await settle(a, b);
        expect(planOf(b, id), at).toEqual(planOf(a, id));
        const plan = planOf(a, id);
        const wrong = a.port.getSnapshot().problems[id]!.filter((p) => p.code === 'sharesWrong');
        for (const pot of plan.batches) {
          const meals = plan.meals.filter((m) => potOf.get(mealKey(m)) === pot.id);
          // Nobody here says anything about their own meal: a cooked pot was eaten by all.
          if (pot.cooked) for (const meal of meals) expect(meal.batchId, `${at}: eaten`).toBe(pot.id);
          const nothing =
            meals.some((m) => m.batchId === pot.id && m.share! <= SHARE_TOLERANCE) ||
            plan.guests.some((g) => g.batchId === pot.id && g.servings <= SHARE_TOLERANCE);
          if (pot.marked && nothing) {
            count('nothing');
            expect(
              wrong.map((p) => p.batchId),
              `${at}: said`,
            ).toContain(pot.id);
          }
        }
      };

      for (; n < 30; n++) {
        const on = random() < 0.5 ? a : b;
        const plan = planOf(on, id);
        const due = plan.batches.filter((batch) => batch.cookDate <= today);
        const roll = random();
        if (roll < 0.34) {
          const not = new Set(due.filter(() => roll >= 0.17 && random() < 0.6).map((batch) => batch.id));
          const step = await answer(on, (batch) => not.has(batch.id));
          if (step) steps.get(on)!.push(step);
          if (step) count(not.size ? 'not quite' : 'yes');
        } else if (roll < 0.42) {
          const pot = pick(due.filter((batch) => !batch.cooked));
          if (pot) await cook(on, id, pot.id, 1000);
          if (pot) count('cook');
        } else if (roll < 0.52) {
          const pot = pick(due.filter((batch) => batch.cooked));
          if (pot) await dispatch(on, { kind: 'uncook', batchId: pot.id });
          if (pot) count('uncook');
        } else if (roll < 0.62) {
          const of = steps.get(on)!.pop();
          if (of)
            await dispatch(on, { kind: 'undo', of }).catch((error: unknown) => {
              if (!(error instanceof UndoRefused)) throw error;
            });
          if (of) count('undo');
        } else if (roll < 0.74) {
          const meal = pick(
            due.flatMap((batch) =>
              plan.guests.some((g) => g.batchId === batch.id)
                ? []
                : sittings(plan, batch.id).filter((m) => m.date <= today),
            ),
          );
          if (meal) await guests(on, id, meal, GUESTS);
          if (meal) count('guests');
        } else if (roll < 0.82) {
          await dispatch(on, { kind: 'savePlan', plan, chains: [] });
          count('save');
        } else {
          on.online = !on.online;
        }
        await written();
        for (const one of [a, b]) if (one.online) await one.engine.sync();
        if (n % 10 === 9) await check('check');
      }
      await settle(a, b);
      for (const pot of planOf(a, id).batches.filter((batch) => batch.cooked))
        await dispatch(a, { kind: 'uncook', batchId: pot.id });
      await check('all taken back');
      for (const guest of planOf(a, id).guests) expect(guest.servings, 'guests').toBe(GUESTS);
      expect(a.port.getSnapshot().problems[id]!.map((p) => p.code)).not.toContain('badInput');
      await closeServed();
    }
    told = null;
    for (const what of ['yes', 'not quite', 'cook', 'uncook', 'undo', 'guests', 'save', 'nothing']) {
      const ran = `${what} in seeds ${from} to ${to - 1}, ids +${added}: ${JSON.stringify([...done])}`;
      expect(done.get(what) ?? 0, ran).toBeGreaterThan(0);
    }
  }, 590_000);
});

describe('the ordinary one taken on one phone', () => {
  const VERSION = 'yoghurt-3-5-lactose-free';
  /** As stored and as shown. A cooked pot is stored as it was cooked and read through `asBought`. */
  const potsOf = (on: Phone, id: Id) => [
    ...storedPlan(on, id).batches.filter((batch) => !batch.marked),
    ...planOf(on, id).batches,
  ];
  const saysFree = (batch: Batch) => Object.values(batch.swaps ?? {}).includes(VERSION);
  /** A pot with yoghurt that both eat from, before anybody has answered about milk. */
  const unasked = async () => {
    const s = await serve();
    const { a, b, id } = await household(s);
    const { id: potId } = shared(planOf(a, id))[0]!;
    const plan = planOf(a, id);
    const batches = plan.batches.map((batch) =>
      batch.id === potId ? { ...batch, recipeId: 'mirza-ghasemi' } : batch,
    );
    await dispatch(a, { kind: 'savePlan', plan: { ...plan, batches }, chains: [] });
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: undefined } });
    await settle(a, b);
    return { s, a, b, id, potId };
  };
  /** The pot that both eat from holds the version; one of them takes lactose-free. */
  const planned = async () => {
    const { s, a, b, id, potId } = await unasked();
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: [] } } });
    await settle(a, b);
    const held = planOf(a, id)
      .batches.filter(saysFree)
      .map((batch) => batch.id);
    expect(held).toContain(potId);
    return { s, a, b, id, potId, held };
  };
  /** As "⋯" of the row does it; with some at home no row of the version is listed, so one is made up. */
  const take = (on: Phone) => {
    const shown = on.port.getSnapshot();
    const row: ListItem = shown.list.find((one) => one.ingredientId === VERSION && !one.checked) ?? {
      ...{ id: newId(), ingredientId: VERSION, text: '', packs: [{ grams: 500, count: 1 }] },
      ...{ chain: null, list: 'week', checked: false, checkedPacks: null, finished: null },
      ...{ part: 1, neededGrams: 500, source: 'plan', weekPlanId: shown.plans[0]!.id },
    };
    return dispatch(on, { kind: 'rows', ...takeOrdinary(shown, row, today) });
  };
  const otherDish = [...recipes.values()].find(
    (dish) => dish.id !== 'mirza-ghasemi' && dish.items.some((row) => row.ingredientId === 'yoghurt-3-5'),
  )!;
  const save = (on: Phone, id: Id, change: (batch: Batch) => Batch) => {
    const plan = planOf(on, id);
    return dispatch(on, {
      kind: 'savePlan',
      plan: { ...plan, batches: plan.batches.map(change) },
      chains: [],
    });
  };

  const CHANGES: Record<string, (b: Phone, id: Id, potId: Id) => Promise<unknown>> = {
    'an answer': (b) =>
      dispatch(b, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: ['hidden'] } } }),
    'another eater': (b) =>
      dispatch(b, { kind: 'savePerson', id: personB, patch: { lactoseFree: { fine: [] } } }),
    'the amount': (b, id, potId) =>
      save(b, id, (batch) => (batch.id === potId ? { ...batch, scale: batch.scale * 1.5 } : batch)),
    'the dish': (b, id, potId) =>
      save(b, id, (batch) => (batch.id === potId ? { ...batch, recipeId: otherDish.id, swaps: {} } : batch)),
    'it as cooked': (b, id, potId) => cook(b, id, potId, 1000),
    'it as cooked, by an app from before': (b, _, potId) =>
      (b.engine as unknown as Sync).edit(newId(), (tx) => tx.put('batches', potId, { cookedOn: today })),
    'the amount, on its day': (b, id, potId) => {
      today = planOf(b, id).batches.find((batch) => batch.id === potId)!.cookDate;
      return save(b, id, (batch) => (batch.id === potId ? { ...batch, scale: batch.scale * 1.5 } : batch));
    },
  };

  for (const [what, change] of Object.entries(CHANGES))
    for (const first of ['the take', 'the change'])
      it(`leaves no pot lactose-free where the other changes ${what} offline, ${first} first`, async () => {
        const { a, b, id, potId, held } = await planned();
        a.online = false;
        b.online = false;
        const day = today;
        // The other one comes later and wins what both wrote.
        const taken = async () => {
          const moved = today;
          today = day;
          await take(a);
          today = moved;
        };
        if (first === 'the take') await taken();
        await change(b, id, potId);
        await written();
        if (first === 'the change') await taken();
        await settle(a, b);
        await settle(a, b);
        const sent = a.sent + b.sent;
        await settle(a, b);
        expect(a.sent + b.sent).toBe(sent);
        for (const on of [a, b]) {
          const taken = potsOf(on, id).filter((batch) => held.includes(batch.id));
          expect(taken.filter(saysFree)).toEqual([]);
        }
      });

  const noneOrdinaryFree = async (a: Phone, b: Phone, id: Id, at: string) => {
    // What one writes after a sync takes another round to get to the other.
    for (const on of [a, b, a, b]) {
      on.online = true;
      await on.engine.sync();
      await written();
    }
    await settle(a, b);
    const sent = a.sent + b.sent;
    await settle(a, b);
    expect(a.sent + b.sent, `${at}: still writing`).toBe(sent);
    for (const on of [a, b])
      for (const batch of potsOf(on, id))
        if (batch.ordinary?.includes('yoghurt-3-5'))
          expect(saysFree(batch), `${at}: ${batch.id}`).toBe(false);
  };

  // It took three rounds to show: what is written once over the same is not written again.
  it('stays ordinary in every round of taking it, a change of the amount and getting it after all', async () => {
    const { a, b, id, potId } = await planned();
    for (let round = 1; round <= 5; round++) {
      a.online = false;
      b.online = false;
      await take(a);
      await save(b, id, (batch) => (batch.id === potId ? { ...batch, scale: round % 2 ? 1.5 : 1 } : batch));
      await noneOrdinaryFree(a, b, id, `round ${round}`);
      const puts = gotLactoseFree(a.port.getSnapshot(), 'yoghurt-3-5', today);
      await dispatch(a, { kind: 'rows', puts });
      await settle(a, b);
      for (const on of [a, b])
        expect(
          potsOf(on, id)
            .filter((batch) => batch.id === potId)
            .map(saysFree),
        ).toEqual([true, true]);
    }
  });
  // One history a test, so that its database and phones are closed before the next one.
  it.each([1, 2, 3])(
    'holds over many rounds of both taps with changes on the other phone, history %i',
    async (seed) => {
      today = START;
      const random = rng(seed);
      const { a, b, id, potId } = await planned();
      const amount = (on: Phone) =>
        save(on, id, (batch) =>
          batch.id === potId ? { ...batch, scale: batch.scale === 1.5 ? 1 : 1.5 } : batch,
        );
      const eater = (on: Phone) => {
        const has = on.port.getSnapshot().people.find((one) => one.id === personB)!.lactoseFree;
        const patch = { lactoseFree: has ? undefined : { fine: [] } };
        return dispatch(on, { kind: 'savePerson', id: personB, patch });
      };
      const check = async (at: string) => {
        await noneOrdinaryFree(a, b, id, at);
        for (const on of [a, b]) {
          const { people } = on.port.getSnapshot();
          for (const plan of [storedPlan(on, id), planOf(on, id)])
            for (const batch of plan.batches) {
              const recipe = recipes.get(batch.recipeId)!;
              if (!recipe.items.some((row) => row.ingredientId === 'yoghurt-3-5')) continue;
              const eaters = eatersOf(batch, plan.meals, people);
              expect(saysFree(batch), `${at}: ${batch.id}`).toBe(
                'yoghurt-3-5' in swapsFor(recipe, eaters, ingredients, {}, batch.ordinary),
              );
            }
        }
      };
      for (let step = 1; step <= 10; step++) {
        const [tapping, other] = random() < 0.7 ? [a, b] : [b, a];
        const back = tookOrdinary(tapping.port.getSnapshot(), 'yoghurt-3-5', today).length > 0;
        const dice = random();
        const change = dice < 0.7 ? amount : dice < 0.85 ? eater : null;
        a.online = false;
        b.online = false;
        const tap = async () => {
          if (!back) return take(tapping);
          const puts = gotLactoseFree(tapping.port.getSnapshot(), 'yoghurt-3-5', today);
          return dispatch(tapping, { kind: 'rows', puts });
        };
        const isFirst = random() < 0.7;
        if (isFirst) await tap();
        await change?.(other);
        await written();
        if (!isFirst) await tap();
        await check(`step ${step}`);
      }
    },
  );

  it('shows and records no pot lactose-free while what is stored still says so', async () => {
    const { s, a, id, potId } = await planned();
    await take(a);
    const pot = (plan: WeekPlan) => plan.batches.find((batch) => batch.id === potId)!;
    // As after a sync, before anything has followed it.
    const swaps = { 'yoghurt-3-5': VERSION };
    await (a.engine as unknown as Sync).edit(newId(), (tx) => tx.put('batches', potId, { swaps }));
    expect(saysFree(pot(storedPlan(a, id)))).toBe(true);
    expect(saysFree(pot(planOf(a, id)))).toBe(false);
    // A cooking that does not say what went in takes what the screen showed.
    await cook(a, id, potId, 1000);
    await settle(a);
    expect([...(await recordsOf(s, potId)).values()]).toEqual([{ free: false, ordinary: ['yoghurt-3-5'] }]);
  });

  it('stays so after the next answers on both, and ends with a dish picked anew', async () => {
    const { a, b, id, potId, held } = await planned();
    await take(a);
    await settle(a, b);
    await dispatch(b, { kind: 'savePerson', id: personB, patch: { lactoseFree: { fine: [] } } });
    await settle(a, b);
    await dispatch(b, { kind: 'savePerson', id: personB, patch: { lactoseFree: undefined } });
    await settle(a, b);
    for (const on of [a, b])
      expect(potsOf(on, id).filter((batch) => held.includes(batch.id) && saysFree(batch))).toEqual([]);
    await save(b, id, (batch) =>
      batch.id === potId ? { ...batch, recipeId: otherDish.id, swaps: {} } : batch,
    );
    await settle(a, b);
    for (const on of [a, b]) {
      const pot = potsOf(on, id).filter((batch) => batch.id === potId);
      expect(pot.map((batch) => [saysFree(batch), batch.ordinary])).toEqual([
        [true, undefined],
        [true, undefined],
      ]);
    }
  });

  // Cooked ---------------------------------------------------------------------

  const ORDINARY = 'yoghurt-3-5';
  /** A kilo of each at home. */
  const bothAtHome = async (on: Phone) => {
    const { lots, moves, ingredients } = on.port.getSnapshot();
    const enter = [VERSION, ORDINARY].map((ingredientId): StockAction => ({
      ...{ do: 'enter', ingredientId, grams: 1000, packGrams: 1000 },
      ...{ rough: false, opened: false, place: 'fridge', origin: 'bought' },
    }));
    const puts = toWrites(enter, lots, moves, ingredients, newId(), today);
    if ('refused' in puts) throw new Error(puts.refused);
    await dispatch(on, { kind: 'rows', puts });
  };
  /** What was taken of the lactose-free and of the ordinary one, in grams. */
  const used = (on: Phone) =>
    [VERSION, ORDINARY].map((food) => 1000 - Math.round(gramsOf(on, food, 'fridge')));
  const potOfPhone = (on: Phone, id: Id, potId: Id) =>
    planOf(on, id).batches.find((batch) => batch.id === potId)!;
  /** "Mark as cooked" on the recipe page; returns the id of the step. */
  const mark = async (on: Phone, id: Id, potId: Id): Promise<Id> => {
    const { stock, recipes, ingredients, lots } = on.port.getSnapshot();
    const batches = cookUses(planOf(on, id), [potId], [], stock, recipes, ingredients, today, { lots });
    const logs = [{ batchId: potId, group: '', cookedOn: today, netGrams: 1000, potId: null }];
    const swaps = { [potId]: potOfPhone(on, id, potId).swaps ?? {} };
    const opId = newId();
    await on.port.dispatch({ opId, kind: 'cookBatch', batches, logs, swaps });
    return opId;
  };
  const uncook = (on: Phone, potId: Id) => dispatch(on, { kind: 'uncook', batchId: potId });
  /** "Got the lactose-free one after all"; `false` where it is not offered. */
  const afterAll = async (on: Phone): Promise<boolean> => {
    const puts = gotLactoseFree(on.port.getSnapshot(), ORDINARY, today);
    if (puts.length > 0) await dispatch(on, { kind: 'rows', puts });
    return puts.length > 0;
  };
  interface Record_ {
    batch_id: Id;
    group: string | null;
    deleted: boolean;
    cooking: { swaps: Record<Id, Id> | null; ordinary: Id[] | null } | null;
  }
  /** The records of cooking of the pot that stand on the server, by the step that wrote them. */
  const recordsOf = async (s: Served, potId: Id) => {
    const all = (await contents(s.w.db, s.w.home)).cook_logs as Record_[];
    const own = all.filter((r) => r.batch_id === potId && !r.deleted && r.group?.startsWith('by|'));
    return new Map(
      own.map((r) => [
        r.group!.split('|')[1]!,
        { free: saysFree(r.cooking as unknown as Batch), ordinary: r.cooking!.ordinary ?? [] },
      ]),
    );
  };
  const isWarned = (on: Phone, potId: Id) =>
    affectedMeals(on.port.getSnapshot(), today).some((meal) => meal.batch.id === potId);
  /** What both show of the pot, which must be the same. */
  const seen = (on: Phone, id: Id, potId: Id) => {
    const pot = potOfPhone(on, id, potId);
    return {
      cooked: pot.cooked === true,
      free: saysFree(pot),
      ordinary: pot.ordinary?.includes(ORDINARY) === true,
      warned: isWarned(on, potId),
      used: used(on),
    };
  };
  const both = async (a: Phone, b: Phone, id: Id, potId: Id, at: string) => {
    await noneOrdinaryFree(a, b, id, at);
    expect(seen(b, id, potId), at).toEqual(seen(a, id, potId));
    return seen(a, id, potId);
  };
  const ordinaryCooked = { cooked: true, free: false, ordinary: true, warned: true };
  const freeCooked = { cooked: true, free: true, ordinary: false, warned: false };

  it('records what was cooked and takes that from stock, taken back and cooked again alike', async () => {
    const { s, a, b, id, potId } = await planned();
    await bothAtHome(a);
    await take(a);
    await settle(a, b);
    const step = await mark(b, id, potId);
    let shown = await both(a, b, id, potId, 'cooked');
    expect(shown).toMatchObject(ordinaryCooked);
    expect(shown.used[0]).toBe(0);
    expect(shown.used[1]).toBeGreaterThan(0);
    expect([...(await recordsOf(s, potId))]).toEqual([[step, { free: false, ordinary: [ORDINARY] }]]);
    // A cooked pot keeps what was cooked.
    await afterAll(a);
    expect(await both(a, b, id, potId, 'after all, cooked')).toMatchObject(ordinaryCooked);

    await uncook(a, potId);
    shown = await both(a, b, id, potId, 'taken back');
    expect(shown.used).toEqual([0, 0]);
    // The tap above was made for the other pots only.
    expect(shown).toMatchObject({ cooked: false, free: false, ordinary: true, warned: true });
    expect(await afterAll(b)).toBe(true);
    expect(await both(a, b, id, potId, 'after all')).toMatchObject({ free: true, ordinary: false });

    const again = await mark(a, id, potId);
    shown = await both(a, b, id, potId, 'cooked again');
    expect(shown).toMatchObject(freeCooked);
    expect(shown.used[1]).toBe(0);
    expect(shown.used[0]).toBeGreaterThan(0);
    expect([...(await recordsOf(s, potId))]).toEqual([[again, { free: true, ordinary: [] }]]);
    await uncook(b, potId);
    expect(await both(a, b, id, potId, 'open again')).toMatchObject({ cooked: false, free: true });
  });

  // The record of a phone that had not heard of the answer says nothing of a version.
  for (const first of ['the one that had not heard', 'the one that had'])
    it(`is not lactose-free where one cooked it before hearing of the answer, ${first} first`, async () => {
      const { s, a, b, id, potId } = await unasked();
      b.online = false;
      await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: [] } } });
      a.online = false;
      expect(saysFree(potOfPhone(a, id, potId))).toBe(true);
      expect(saysFree(potOfPhone(b, id, potId))).toBe(false);
      // The later one is the one that is shown.
      for (const on of first === 'the one that had' ? [a, b] : [b, a]) {
        await mark(on, id, potId);
        await written();
      }
      const shown = await both(a, b, id, potId, 'cooked twice');
      expect(shown).toMatchObject({ cooked: true, free: false, warned: true });
      const records = [...(await recordsOf(s, potId)).values()];
      expect(records.map((record) => record.free).sort()).toEqual([false, true]);
      // A save of the week keeps nothing of this on the pot, as nobody has said it there.
      await save(a, id, (batch) => (batch.id === potId ? batch : { ...batch, scale: batch.scale * 1.5 }));
      await settle(a, b);
      expect(storedPlan(b, id).batches.find((batch) => batch.id === potId)!.ordinary).toBeUndefined();
      // Taken back, it is the pot as planned again.
      await uncook(a, potId);
      await uncook(a, potId);
      expect(await both(a, b, id, potId, 'taken back')).toMatchObject({ cooked: false, free: true });
    });

  for (const first of ['the ordinary one', 'the lactose-free one'])
    it(`warns where both phones cook it, each with another product, ${first} first`, async () => {
      const { s, a, b, id, potId } = await planned();
      await bothAtHome(a);
      await settle(a, b);
      a.online = false;
      b.online = false;
      // Only one of them heard that the ordinary one was bought.
      const ofA = async () => {
        await take(a);
        return mark(a, id, potId);
      };
      const ofB = () => mark(b, id, potId);
      const steps = first === 'the ordinary one' ? [await ofA(), await ofB()] : [await ofB(), await ofA()];
      const shown = await both(a, b, id, potId, 'both cooked');
      // The one written last stands: its record says what was cooked, and its food is what is gone.
      expect(shown).toMatchObject(ordinaryCooked);
      const records = await recordsOf(s, potId);
      expect([...records.values()].map((r) => r.free).sort()).toEqual([false, true]);
      const stands = records.get(steps[1]!)!;
      expect(shown.used.map((grams) => grams > 0)).toEqual([stands.free, !stands.free]);
      await uncook(a, potId);
      expect(await both(a, b, id, potId, 'taken back')).toMatchObject({
        ...{ cooked: false, free: false, ordinary: true, warned: true, used: [0, 0] },
      });
    });

  it('warns where the other phone cooked it before it heard of the ordinary one', async () => {
    const { s, a, b, id, potId } = await planned();
    await bothAtHome(a);
    await settle(a, b);
    a.online = false;
    b.online = false;
    await mark(b, id, potId);
    await take(a);
    const shown = await both(a, b, id, potId, 'synced');
    expect(shown).toMatchObject(ordinaryCooked);
    // The lactose-free one went into the pot, by the phone that cooked.
    expect(shown.used.map((grams) => grams > 0)).toEqual([true, false]);
    expect([...(await recordsOf(s, potId)).values()]).toEqual([{ free: true, ordinary: [] }]);
    // Only the tap says otherwise, so it can be taken back, by the phone that tapped.
    expect(await afterAll(a)).toBe(true);
    expect(await both(a, b, id, potId, 'after all')).toMatchObject(freeCooked);
    expect([...(await recordsOf(s, potId)).values()]).toEqual([{ free: true, ordinary: [] }]);
    await uncook(b, potId);
    expect(await both(a, b, id, potId, 'taken back')).toMatchObject({ free: true, ordinary: false });
  });

  // From the day after on the leftovers are what is warned of.
  for (const what of ['never cooked', 'cooked and taken back'])
    it(`still offers "after all" the day after, the pot ${what}`, async () => {
      const { a, b, id, potId } = await planned();
      await bothAtHome(a);
      await take(a);
      await settle(a, b);
      const pot = potOfPhone(a, id, potId);
      today = addDays(pot.cookDate, 1);
      expect(planOf(a, id).meals.some((m) => m.batchId === potId && m.date >= today)).toBe(true);
      if (what === 'cooked and taken back') {
        await mark(b, id, potId);
        await uncook(b, potId);
        await settle(a, b);
      }
      expect(isWarned(b, potId)).toBe(true);
      expect(await afterAll(b)).toBe(true);
      expect(await both(a, b, id, potId, 'after all')).toMatchObject({
        free: true,
        ordinary: false,
        warned: false,
      });
    });

  // Taking back shows the rows again, which another phone may have worked out since.
  it('is worked out from its rows again where a cooking with the ordinary one is taken back', async () => {
    const { a, b, id, potId } = await unasked();
    a.online = false;
    await mark(a, id, potId);
    await written();
    await dispatch(b, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: [] } } });
    // Cooked and taken back by hand after it: from now on the row holds what this phone worked out.
    await mark(b, id, potId);
    await uncook(b, potId);
    expect(await both(a, b, id, potId, 'cooked')).toMatchObject({ cooked: true, free: false, warned: true });
    await uncook(b, potId);
    expect(await both(a, b, id, potId, 'taken back')).toMatchObject({
      ...{ cooked: false, free: true, warned: false },
    });
  });

  it('warns where the record of the other cooking names another dish', async () => {
    const { a, b, id, potId } = await unasked();
    // The yoghurt of this one is cooked into the pot, not a side of the plate.
    const inPot = [...recipes.values()].find((dish) =>
      dish.items.some((row) => row.ingredientId === ORDINARY && !row.plate),
    )!;
    await save(a, id, (batch) => (batch.id === potId ? { ...batch, recipeId: inPot.id, swaps: {} } : batch));
    await settle(a, b);
    b.online = false;
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: [] } } });
    // A dish without dairy, picked without the other phone, and cooked by it later.
    const plain = [...recipes.values()].find((dish) =>
      dish.items.every((row) => !ingredients.get(row.ingredientId)!.labels.includes('lactose')),
    )!;
    await save(a, id, (batch) => (batch.id === potId ? { ...batch, recipeId: plain.id, swaps: {} } : batch));
    await mark(b, id, potId);
    await written();
    await mark(a, id, potId);
    const shown = await both(a, b, id, potId, 'cooked as two dishes');
    expect(shown.cooked).toBe(true);
    for (const on of [a, b]) {
      expect(potOfPhone(on, id, potId).recipeId).toBe(plain.id);
      const warnings = affectedMeals(on.port.getSnapshot(), today).filter((meal) => meal.batch.id === potId);
      expect(warnings.flatMap((meal) => meal.because)).toContainEqual({ ingredientId: ORDINARY });
    }
  });

  for (const first of ['the tap', 'the cooking'])
    it(`keeps the warning where one taps "after all" and the other cooks, ${first} first`, async () => {
      const { s, a, b, id, potId } = await planned();
      await bothAtHome(a);
      await take(a);
      await settle(a, b);
      a.online = false;
      b.online = false;
      if (first === 'the tap') await afterAll(a);
      await mark(b, id, potId);
      await written();
      if (first === 'the cooking') await afterAll(a);
      const shown = await both(a, b, id, potId, 'synced');
      expect(shown).toMatchObject(ordinaryCooked);
      expect(shown.used.map((grams) => grams > 0)).toEqual([false, true]);
      expect([...(await recordsOf(s, potId)).values()]).toEqual([{ free: false, ordinary: [ORDINARY] }]);
      // Without the cooking the later word holds.
      await uncook(b, potId);
      expect(await both(a, b, id, potId, 'taken back')).toMatchObject({ free: true, ordinary: false });
    });

  it('warns where either cooking says so, also the one that does not stand', async () => {
    const { s, a, b, id, potId } = await planned();
    await bothAtHome(a);
    await take(a);
    await settle(a, b);
    a.online = false;
    b.online = false;
    await mark(b, id, potId);
    await written();
    await afterAll(a);
    await mark(a, id, potId);
    const shown = await both(a, b, id, potId, 'synced');
    expect(shown).toMatchObject(ordinaryCooked);
    // The later one stands, and its food is what is gone.
    expect(shown.used.map((grams) => grams > 0)).toEqual([true, false]);
    const found = [...(await recordsOf(s, potId)).values()].map((r) => r.free).sort();
    expect(found).toEqual([false, true]);
  });

  const seeds = (count = '3', from = '1') =>
    Array.from({ length: Number(count) }, (_, n) => Number(from) + n);
  /**
   * Cooking, taking back, undo, saves and both taps on two phones that are mostly apart; with
   * `answers` also the answers about milk, from a household where nobody has given one. After every
   * sync both show the pot alike, and as the records and the pot's row say it.
   */
  const history = async (seed: number, answers: boolean) => {
    today = START;
    const random = rng(seed);
    const { s, a, b, id, potId } = await (answers ? unasked() : planned());
    await bothAtHome(a);
    await settle(a, b);
    /** What the pot said on the phone that cooked it, when it did. */
    const cookedAs = new Map<Id, { free: boolean; ordinary: Id[] }>();
    const steps = new Map([a, b].map((on) => [on, [] as Id[]]));
    /** Mostly without hearing of each other: that is where the two meet. */
    const apart = () => {
      for (const one of [a, b]) one.online = random() < (answers ? 0.15 : 0.3);
    };
    const check = async (at: string) => {
      const shown = await both(a, b, id, potId, at);
      const records = await recordsOf(s, potId);
      expect(shown.cooked, at).toBe(records.size > 0);
      const { people } = a.port.getSnapshot();
      const plan = planOf(a, id);
      const needs = eatersOf(potOfPhone(a, id, potId), plan.meals, people).some((one) => one.lactoseFree);
      // Taken, if the pot's row says so or any cooking that stands.
      const stored = (await contents(s.w.db, s.w.home)).batches as { id: Id; ordinary: Id[] | null }[];
      const tapped = (stored.find((row) => row.id === potId)!.ordinary ?? []).includes(ORDINARY);
      const recorded = [...records.values()].some((record) => record.ordinary.includes(ORDINARY));
      // Lactose-free only if the row does not say otherwise and every record says the version.
      const left = tapped || recorded || [...records.values()].some((record) => !record.free);
      if (tapped || recorded) expect(shown.ordinary, `${at}: said`).toBe(true);
      else if (!left) expect(shown.ordinary, `${at}: said of nothing`).toBe(false);
      const offered = tookOrdinary(a.port.getSnapshot(), ORDINARY, today).some((p) => p.batch.id === potId);
      const unrecorded = [...records.values()].every((r) => r.free && !r.ordinary.includes(ORDINARY));
      expect(offered, `${at}: offered`).toBe(tapped && unrecorded);
      if (!shown.cooked) {
        expect(shown.used, at).toEqual([0, 0]);
        expect(shown.free, `${at}: free`).toBe(needs && !tapped);
        expect(shown.warned, `${at}: warned`).toBe(needs && tapped);
        return;
      }
      expect(shown.warned, `${at}: warned`).toBe(needs && left);
      expect(shown.free, `${at}: free`).toBe(!left);
      for (const [step, record] of records) {
        expect(record, `${at}: record`).toEqual(cookedAs.get(step));
      }
      // The food of one cooking is gone, that of the record that stands.
      const { moves } = a.port.getSnapshot();
      const [step, ...more] = new Set(
        moves.flatMap((m) => (m.kind === 'use' && m.ref === potId && !m.deleted ? [m.op] : [])),
      );
      expect(more, at).toEqual([]);
      const stands = records.get(step!)!;
      expect(
        shown.used.map((grams) => grams > 0),
        `${at}: stock`,
      ).toEqual([stands.free, !stands.free]);
    };
    const done: string[] = [];
    apart();
    for (let step = 1; step <= 14; step++) {
      const on = random() < 0.5 ? a : b;
      // With the answers a step is often one of them or a cooking, so that both phones cook the pot
      // with different knowledge.
      const pick = answers ? random() : 1;
      const roll = pick < 0.2 ? -1 : pick < 0.5 ? 0.4 : random();
      const cooked = potOfPhone(on, id, potId).cooked === true;
      let what = 'nothing';
      if (roll < 0) {
        const who = random() < 0.7 ? personA : personB;
        const has = on.port.getSnapshot().people.find((one) => one.id === who)!.lactoseFree;
        what = `${who === personA ? 'first' : 'second'} person ${has ? 'takes all' : 'takes lactose-free'}`;
        const patch = { lactoseFree: has ? undefined : { fine: [] } };
        await dispatch(on, { kind: 'savePerson', id: who, patch });
      } else if (roll < 0.2) {
        what = 'take';
        await take(on);
      } else if (roll < 0.35) {
        if (await afterAll(on)) what = 'after all';
      } else if (roll < 0.57) {
        if (cooked) {
          what = 'uncook';
          await uncook(on, potId);
        } else {
          what = 'cook';
          const pot = potOfPhone(on, id, potId);
          const as = { free: saysFree(pot), ordinary: pot.ordinary ?? [] };
          const opId = await mark(on, id, potId);
          cookedAs.set(opId, as);
          steps.get(on)!.push(opId);
        }
      } else if (roll < 0.66) {
        const last = steps.get(on)!.pop();
        if (last) {
          what = 'undo';
          await dispatch(on, { kind: 'undo', of: last }).catch((error: unknown) => {
            expect(error).toBeInstanceOf(UndoRefused);
          });
        }
      } else if (roll < 0.72) {
        what = 'save';
        await dispatch(on, { kind: 'savePlan', plan: planOf(on, id), chains: [] });
      } else if (roll < 0.77) {
        if (!cooked) {
          what = 'amount';
          await save(on, id, (batch) =>
            batch.id === potId ? { ...batch, scale: batch.scale === 1.5 ? 1 : 1.5 } : batch,
          );
        }
      } else if (roll < 0.82) {
        if (!cooked) {
          what = 'dish';
          const other = potOfPhone(on, id, potId).recipeId === otherDish.id ? 'mirza-ghasemi' : otherDish.id;
          await save(on, id, (batch) =>
            batch.id === potId ? { ...batch, recipeId: other, swaps: {} } : batch,
          );
        }
      } else {
        what = 'sync';
      }
      done.push(`${on === a ? 'a' : 'b'} ${what}`);
      await written();
      if (what === 'sync') {
        await check(`seed ${seed}: ${done.join(', ')}`);
        apart();
      } else for (const one of [a, b]) if (one.online) await one.engine.sync();
    }
    await check(`seed ${seed}: ${done.join(', ')}`);
  };
  // One history a test, so that its database and phones are closed before the next one.
  it.each(seeds(process.env.POTS, process.env.POTS_FROM))(
    'says what was cooked over cooking, taking back and both taps on two phones, history %i',
    (seed) => history(seed, false),
  );
  it.each(seeds(process.env.ANSWERS, process.env.ANSWERS_FROM))(
    'says it with the answers about milk given while a phone is offline, history %i',
    (seed) => history(seed, true),
  );
});
