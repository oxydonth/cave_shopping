// Two phones at random, with the real store's rows, stamps and merge: ticks (also of
// less than asked), unticks, "Done shopping", other dishes, cooking, typed entries,
// often without a connection. Whatever happens, shopping exactly what the list says
// leaves nothing missing, nothing is on it twice, and no entry is lost.
import { describe, expect, it } from 'vitest';
import { rng } from '../../domain/random.ts';
import type { Id, ListItem, WeekPlan } from '../../domain/types.ts';
import { toSyncData } from '../../sync/map.ts';
import { mergeRow, type StoredRow } from '../../sync/merge.ts';
import { createClock } from '../../sync/stamp.ts';
import type { TableName } from '../../sync/tables.ts';
import { runEdit, type Tx } from '../../sync/tx.ts';
import { ingredients, recipes } from '../fake/data.ts';
import { deriveAll, packsOf, writeList } from './deriveList.ts';
import { boughtActions, cookUses, stockItems, toWrites } from './inventory.ts';
import { allocate } from './logic.ts';

// `SIM_HISTORIES=10000` looks further than the everyday run.
const HISTORIES = Number(
  import.meta.env['SIM_HISTORIES'] ?? (import.meta.env['SIM_SIZE'] === 'small' ? 60 : 300),
);
const TODAY = '2027-01-04';
const DISHES = ['lentil-soup', 'barley-risotto', 'chicken-tray', 'adas-polo', 'ash', 'porridge'];

type Tables = Map<TableName, Map<Id, StoredRow>>;

function phone(device: string) {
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
  const edit = (fn: (tx: Tx) => void) => {
    for (const change of runEdit(reader, clock, fn)) table(change.table).set(change.id, change.after);
  };
  const data = () => toSyncData(tables, { me: 'person-a', keepsWeight: false });
  const stock = () => {
    const { lots, moves } = data();
    return stockItems(lots, moves, ingredients, TODAY);
  };
  /** As the port does after every change. */
  const derive = () => {
    const changes = deriveAll(data(), stock(), recipes, ingredients, TODAY, null);
    edit((tx) => writeList(tx, changes));
    return changes;
  };
  const receive = (other: Tables) => {
    for (const [name, rows] of other) {
      for (const [id, row] of rows) {
        for (const stamp of Object.values(row.stamps)) clock.see({ stamp });
        table(name).set(id, mergeRow(name, table(name).get(id), row));
      }
    }
  };
  return { tables, edit, data, stock, derive, receive };
}
type Phone = ReturnType<typeof phone>;

const weekPlan = (dishes: string[], scales: number[]): WeekPlan => ({
  id: 'plan',
  weekStart: '2027-01-03',
  shoppingDay: '2027-01-02',
  batches: dishes.map((recipeId, n) => ({
    id: `b${n}`,
    recipeId,
    scale: scales[n]!,
    cookDate: `2027-01-0${5 + n}`,
  })),
  meals: dishes.map((_, n) => ({
    personId: 'person-a',
    date: `2027-01-0${5 + n}`,
    slot: 'dinner',
    kind: 'batch',
    batchId: `b${n}`,
    share: 1,
  })),
  guests: [],
});

const unbought = (p: Phone) => p.data().list.filter((r) => !r.checked && !r.finished);
const trolley = (p: Phone) => p.data().list.filter((r) => r.checked && !r.finished);

/** "Done shopping", with the lots the app would write. */
function putAway(p: Phone, rows: ListItem[], op: string) {
  const actions = boughtActions(rows, ingredients, TODAY);
  const writes = toWrites(actions, [], [], ingredients, op, TODAY);
  if ('refused' in writes) throw new Error(writes.refused);
  const items = rows.map((r) => ({ id: r.id, chain: null, trip: 1 }));
  p.edit((tx) => tx.finishShopping(items, TODAY, writes));
}

/** Ticks every planned row as it is listed and puts the trolley away. */
function buyTheList(p: Phone, op: string) {
  const open = unbought(p).filter((r) => r.source === 'plan');
  p.edit((tx) => {
    for (const r of open) tx.put('list_items', r.id, { checked: true, checkedPacks: r.packs });
  });
  const rows = trolley(p);
  if (rows.length > 0) putAway(p, rows, op);
}

const seen = { ticks: 0, finishes: 0, swaps: 0, cooked: 0, typed: 0 };

function history(seed: number) {
  const random = rng(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const scale = () => pick([0.5, 1, 2, 3, 6]);
  const phones = [phone('aaaaaaaa'), phone('bbbbbbbb')] as const;
  const dishes = [pick(DISHES), pick(DISHES), pick(DISHES)];
  phones[0].edit((tx) => tx.saveWeek(weekPlan(dishes, [scale(), scale(), scale()]), []));
  phones[0].derive();
  phones[1].receive(phones[0].tables);
  const typed: string[] = [];
  const trace: string[] = [];
  let step = 0;

  const sync = () => {
    phones[0].receive(phones[1].tables);
    phones[1].receive(phones[0].tables);
    phones[0].derive();
    phones[1].receive(phones[0].tables);
    phones[1].derive();
    phones[0].receive(phones[1].tables);
  };

  const actions = {
    tick: (p: Phone) => {
      const open = unbought(p);
      if (open.length === 0) return;
      const row = pick(open);
      // Sometimes only a part was there, sometimes more was taken.
      const roll = random();
      const packs =
        roll < 0.6 || row.packs.length === 0
          ? row.packs
          : [{ grams: row.packs[0]!.grams * (roll < 0.8 ? 0.5 : 1), count: roll < 0.9 ? 1 : 3 }];
      p.edit((tx) => tx.put('list_items', row.id, { checked: true, checkedPacks: packs }));
      seen.ticks++;
    },
    untick: (p: Phone) => {
      const rows = trolley(p);
      if (rows.length === 0) return;
      const { id } = pick(rows);
      p.edit((tx) => tx.put('list_items', id, { checked: false, checkedPacks: null }));
    },
    finish: (p: Phone) => {
      const rows = trolley(p);
      if (rows.length === 0) return;
      putAway(p, rows, `op-${seed}-${step}`);
      seen.finishes++;
    },
    swap: (p: Phone) => {
      const plan = p.data().plans[0]!;
      const uncooked = plan.batches.filter((b) => !b.cooked);
      if (uncooked.length === 0) return;
      const batch = pick(uncooked);
      const changed = { ...batch, recipeId: pick(DISHES), scale: scale() };
      const batches = plan.batches.map((b) => (b.id === batch.id ? changed : b));
      p.edit((tx) => tx.saveWeek({ ...plan, batches }, []));
      seen.swaps++;
    },
    cook: (p: Phone) => {
      const plan = p.data().plans[0]!;
      const uncooked = plan.batches.filter((b) => !b.cooked);
      if (uncooked.length === 0) return;
      const batch = pick(uncooked);
      const [use] = cookUses(plan, [batch.id], [], p.stock(), recipes, ingredients, TODAY);
      const action = { do: 'cook' as const, batchId: batch.id, uses: use?.uses ?? [] };
      const writes = toWrites([action], [], [], ingredients, `cook-${seed}-${step}`, TODAY);
      if ('refused' in writes) throw new Error(writes.refused);
      const log = { batchId: batch.id, group: null, cookedOn: TODAY, netGrams: null, potId: null };
      p.edit((tx) => tx.cookBatch(batch.id, [log], writes));
      seen.cooked++;
    },
    type: (p: Phone) => {
      const text = `entry ${typed.length}`;
      typed.push(text);
      p.edit((tx) =>
        tx.put('list_items', `typed-${seed}-${step}`, {
          planId: 'plan',
          source: 'manual',
          list: 'week',
          part: 1,
          ingredientId: null,
          text,
          packs: [],
          dropped: false,
        }),
      );
      seen.typed++;
    },
  };
  const often = ['tick', 'tick', 'tick', 'tick', 'untick', 'finish', 'swap', 'swap', 'cook', 'type'] as const;

  for (step = 0; step < 24; step++) {
    const who = random() < 0.5 ? 0 : 1;
    const what = pick(often);
    trace.push(`${who}:${what}`);
    actions[what](phones[who]);
    phones[who].derive();
    if (random() < 0.3) {
      sync();
      trace.push('sync');
    }
  }
  sync();
  sync();
  return { phones, typed, trace: `seed ${seed}: ${trace.join(' ')}` };
}

const byId = (rows: ListItem[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
const missing = (p: Phone) =>
  allocate(p.data().plans[0]!, p.stock(), recipes, ingredients, TODAY).needs.filter((n) => n.grams > 0.5);
const grams = (rows: ListItem[]) => rows.flatMap(packsOf).reduce((sum, p) => sum + p.grams * p.count, 0);

describe('two phones at random', () => {
  it(
    `never buys too little and never lists twice, in ${HISTORIES} histories`,
    () => {
      for (let seed = 1; seed <= HISTORIES; seed++) {
        const { phones, typed, trace } = history(seed);
        const [a, b] = phones;
        expect(byId(b.data().list), trace).toEqual(byId(a.data().list));
        // Nothing left to write on either.
        expect(a.derive(), trace).toEqual({ put: [], remove: [] });
        expect(b.derive(), trace).toEqual({ put: [], remove: [] });

        const list = a.data().list;
        const open = unbought(a).filter((r) => r.source === 'plan');
        expect(new Set(open.map((r) => `${r.list}|${r.ingredientId}`)).size, trace).toBe(open.length);
        const own = list.filter((r) => r.source === 'manual').map((r) => r.text);
        expect(own.sort(), trace).toEqual([...typed].sort());

        // Every need is covered by the trolley and the open row; an open row is there
        // only while the trolley is not enough.
        // A top-up of a speciality food is a need of its own, on the other list.
        const at = (r: ListItem) => `${r.list}|${r.ingredientId}`;
        const need = new Map(
          missing(a).map((n) => [`${n.refill ? 'stockUp' : 'week'}|${n.ingredientId}`, n.grams]),
        );
        for (const id of new Set([...need.keys(), ...open.map(at)])) {
          const inCart = grams(trolley(a).filter((r) => at(r) === id));
          const rows = open.filter((r) => at(r) === id);
          const wanted = need.get(id) ?? 0;
          if (wanted <= inCart + 0.5) expect(rows, `${id} twice, ${trace}`).toEqual([]);
          else expect(inCart + grams(rows), `${id} short, ${trace}`).toBeGreaterThanOrEqual(wanted - 0.5);
        }

        // Buy exactly what it says, put all away: every dish can be cooked.
        buyTheList(a, `last-${seed}`);
        expect(
          missing(a).filter((n) => !n.refill),
          trace,
        ).toEqual([]);
        // Where less was taken than listed, a top-up of a speciality food may be asked
        // for only now that it is put away. It is on the list, and buying it settles all.
        a.derive();
        buyTheList(a, `top-up-${seed}`);
        expect(missing(a), trace).toEqual([]);
      }
      // The histories really did all of it.
      for (const count of Object.values(seen)) expect(count).toBeGreaterThan(HISTORIES / 2);
    },
    30_000 + HISTORIES * 200,
  );
});
