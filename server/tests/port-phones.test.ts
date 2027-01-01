// privacy: sample-data
// The app's port on two phones: the real engine and store against the real service and SQL.
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ingredients } from '../../src/data/ingredients/index.ts';
import { recipes } from '../../src/data/recipes/index.ts';
import { rng } from '../../src/domain/random.ts';
import type { Batch, DateStr, Id, Meal, Person, WeekPlan } from '../../src/domain/types.ts';
import { buildWeek } from '../../src/logic/build.ts';
import { randomInput } from '../../src/logic/test/households.ts';
import { WEEK_START } from '../../src/logic/test/inputs.ts';
import { runs } from '../../src/logic/test/random-week.ts';
import { createEngine, type Send } from '../../src/sync/engine.ts';
import { uuidV5 } from '../../src/sync/ids.ts';
import type { Sync } from '../../src/sync/index.ts';
import { newDevice } from '../../src/sync/stamp.ts';
import { openStore } from '../../src/sync/store.ts';
import { context } from '../../src/ui/eating-out/meals.ts';
import '../../src/ui/list/routes.tsx';
import { boughtActions, cookUses } from '../../src/ui/model/inventory.ts';
import { addDays, createPortioner, eatOut, guestShare } from '../../src/ui/model/logic.ts';
import { newId, type Snapshot } from '../../src/ui/port.ts';
import type { Catalogue } from '../../src/ui/real/afterChange.ts';
import { createRealPort, type Port } from '../../src/ui/real/port.ts';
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
afterEach(closeServed);

interface Phone {
  port: Port;
  engine: Awaited<ReturnType<typeof createEngine>>;
  online: boolean;
  /** Rows that the server did not take. */
  refused: unknown[];
  /** How many rows it has sent. */
  sent: number;
}

/** What both phones take for today. */
let today: DateStr;
let devices = 0;

async function phone(s: Served, name: 'person-a' | 'person-b', catalogue?: Catalogue): Promise<Phone> {
  const from = networkPhone(`login of ${name}`);
  const made = { online: true, refused: [] as unknown[], sent: 0 };
  const send: Send = async (path, body) => {
    if (!made.online) throw new Error('offline');
    const reply = await call(s, from, path, body ? { body } : {});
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
  const port = createRealPort(engine as unknown as Sync, { today: () => today, catalogue });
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
async function build(on: Phone, seed = 1): Promise<Id> {
  const input = weekInput(on.port.getSnapshot(), today, START, { seed });
  const id = newId();
  const result = await on.port.build({ ...input, id }, new AbortController().signal);
  const plan = 'plan' in result ? result.plan : result.closest;
  await dispatch(on, { kind: 'savePlan', plan, chains: [] });
  return id;
}

async function household(s: Served, catalogueOfB?: Catalogue) {
  today = addDays(START, -1);
  const a = await phone(s, 'person-a');
  const b = await phone(s, 'person-b', catalogueOfB);
  await dispatch(a, target(personA, 2400));
  await dispatch(a, target(personB, 1900));
  await settle(a, b);
  const id = await build(a);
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

describe('lactose-free on two phones with different food data', () => {
  it('stops writing, and leaves Undo and cooking on both', async () => {
    // One phone has the newer app, in which the dish takes no yoghurt any more.
    const dish = recipes.get('mirza-ghasemi')!;
    const items = dish.items.filter((row) => row.ingredientId !== 'yoghurt-3-5');
    const newer = new Map(recipes).set(dish.id, { ...dish, items });
    const s = await serve();
    const { a, b, id } = await household(s, { ingredients, recipes: newer });
    const [first, second] = shared(planOf(a, id));
    const pot = (of: WeekPlan, potId: Id) => of.batches.find((batch) => batch.id === potId)!;
    const dishes = async (on: Phone, recipeId: string) => {
      const plan = planOf(on, id);
      const batches = plan.batches.map((batch) =>
        batch.id === first!.id || batch.id === second!.id ? { ...batch, recipeId } : batch,
      );
      const opId = newId();
      await on.port.dispatch({ opId, kind: 'savePlan', plan: { ...plan, batches }, chains: [] });
      return opId;
    };
    /** Both have taken all, and then neither sends anything more. */
    const quiet = async () => {
      await settle(a, b);
      await settle(a, b);
      const sent = a.sent + b.sent;
      await settle(a, b);
      expect(a.sent + b.sent).toBe(sent);
    };
    await dishes(a, 'kuku-sabzi');
    await dispatch(a, { kind: 'savePerson', id: personA, patch: { lactoseFree: { fine: [] } } });
    await quiet();

    const saved = await dishes(a, 'mirza-ghasemi');
    const shown = pot(planOf(a, id), first!.id).swaps!;
    expect(Object.keys(shown)).toEqual(['yoghurt-3-5']);
    const listed = () => a.port.getSnapshot().list.map((row) => row.ingredientId);
    expect(listed()).toContain(shown['yoghurt-3-5']);
    await quiet();
    expect(pot(planOf(a, id), first!.id).swaps).toEqual(shown);
    expect(pot(planOf(b, id), first!.id).swaps).toBeUndefined();

    // The other phone stored its products over the week, which can still be undone.
    await dispatch(a, { kind: 'undo', of: saved });
    await quiet();
    for (const on of [a, b]) expect(pot(planOf(on, id), first!.id).recipeId).toBe('kuku-sabzi');

    await dishes(a, 'mirza-ghasemi');
    await quiet();
    // Stored is what the other phone worked out; this one still shows its own.
    expect(pot(storedPlan(a, id), first!.id).swaps ?? {}).toEqual({});
    expect(pot(planOf(a, id), first!.id).swaps).toEqual(shown);
    // Each cooks with what it shows: this one a day early, the other on the day.
    for (const [on, potId, day, products] of [
      [a, first!.id, today, shown],
      [b, second!.id, second!.cookDate, {}],
    ] as const) {
      today = day;
      await on.port.renew();
      expect(pot(planOf(on, id), potId).swaps ?? {}).toEqual(products);
      await cook(on, id, potId, 1500);
      await quiet();
      for (const other of [a, b]) {
        expect(pot(storedPlan(other, id), potId)).toMatchObject({ cooked: true });
        expect(pot(storedPlan(other, id), potId).swaps ?? {}).toEqual(products);
      }
    }
  });
});

// Every value the server checks ------------------------------------------------

/** Every column a migration checks, and what keeps what the app writes within. */
const CHECKED: Record<string, string> = {
  'avoids.kind': 'the type',
  'avoids.when': 'the type',
  'batches.scale': 'solve, eatOut and buildWeek, tried below',
  'batches.swaps': '`swapsFor`, tried below',
  'chains.reader': 'the type',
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
    const s = await serve();
    today = addDays(WEEK_START, -1);
    const a = await phone(s, 'person-a');
    const ids: Record<string, Id> = { 'person-a': personA, 'person-b': personB };

    for (let seed = 1; seed <= runs(30); seed++) {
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
        expect(a.port.getSnapshot().plans, `seed ${seed}: ${step}`).toBe(a.engine.snapshot().plans);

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
      expect(a.refused, `seed ${seed}`).toEqual([]);
      expect(a.engine.state().unsent, `seed ${seed}`).toBe(0);
    }

    // Each of the values worked out by the app was there.
    const server = (await contents(s.w.db, s.w.home)) as Record<string, Record<string, unknown>[]>;
    const some = (table: string, column: string) =>
      server[table]!.filter((row) => row[column] !== null).length;
    for (const column of [
      'batches.scale',
      'batches.swaps',
      'meals.share',
      'guest_meals.servings',
      'stock_lots.pack_grams',
      'stock_moves.grams',
      'cook_logs.net_g',
    ]) {
      const [table, name] = column.split('.');
      expect(some(table!, name!), column).toBeGreaterThan(5);
    }
  });
});
