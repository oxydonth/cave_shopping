// What the store of WP5 accepts and refuses, the fake port does too. Every case runs
// twice: by hand on `openMemorySync`, and as a `Change` of the port.
import { describe, expect, it } from 'vitest';
import type { CookLog } from '../../domain/types.ts';
import { openMemorySync, type MemorySync, type Tx } from '../../sync/index.ts';
import type { Change } from '../port.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from './index.tsx';
import { rowsOf, setupOf } from './scenarios.ts';

interface Store {
  read(): ReturnType<MemorySync['snapshot']>;
  change(change: Change): Promise<unknown>;
  claim(id: string): Promise<boolean>;
}

const seed = (scenario: 'week' | 'secondPhone') => {
  const setup = setupOf(scenario, FAKE_TODAY);
  return openMemorySync({ me: setup.me, rows: rowsOf(setup, FAKE_TODAY) });
};

/** The same change written directly against the interface of src/sync. */
function direct(sync: MemorySync): Store {
  const edit = (opId: string, fn: (tx: Tx) => void, silent?: true) =>
    sync.edit(opId, fn, silent ? { silent } : undefined);
  return {
    read: () => sync.snapshot(),
    claim: (id) => sync.claimPerson(id),
    async change(c) {
      if (c.kind === 'undo') {
        const reply = await sync.undo(c.of);
        if (!reply.ok) throw new Error(reply.reason);
      } else if (c.kind === 'cookBatch') {
        await edit(c.opId, (tx) => tx.cookBatch(c.batches[0]!.batchId, c.logs, []));
      } else if (c.kind === 'saveItems') {
        await edit(c.opId, (tx) => {
          for (const id of c.remove) tx.remove('list_items', id);
          for (const item of c.add) {
            tx.put('list_items', item.id, {
              planId: item.weekPlanId,
              source: item.source,
              list: item.list,
              part: item.part,
              text: item.text,
            });
          }
        });
      } else if (c.kind === 'checkItem') {
        await edit(c.opId, (tx) => tx.put('list_items', c.itemId, { checked: c.packs !== null }));
      } else if (c.kind === 'rows') {
        await edit(c.opId, (tx) => c.puts.forEach((p) => tx.put(p.table as 'pots', p.id, p.patch)), c.silent);
      }
    },
  };
}

const viaPort = (port: FakePort): Store => ({
  read: () => port.getSnapshot(),
  claim: (id) => port.claimPerson(id),
  change: (c) => port.dispatch(c),
});

const STORES = {
  memory: (s: 'week' | 'secondPhone') => direct(seed(s)),
  'fake port': (s: 'week' | 'secondPhone') => viaPort(createFakePort(s)),
};

const tick = (store: Store, opId: string, n = 0): Change => ({
  opId,
  kind: 'checkItem',
  itemId: store.read().list[n]!.id,
  packs: [{ grams: 1, count: 1 }],
});
const pot = (opId: string, id: string, name: string, silent?: true): Change => ({
  opId,
  kind: 'rows',
  puts: [{ table: 'pots', id, patch: { name } }],
  ...(silent && { silent }),
});

describe.each(Object.entries(STORES))('%s', (_, open) => {
  const uncooked = (store: Store) => store.read().plans[0]!.batches.find((b) => !b.cooked)!.id;
  const cook = (batchId: string, logs: CookLog[]): Change => ({
    opId: 'cook',
    kind: 'cookBatch',
    batches: [{ batchId, uses: [] }],
    logs,
  });

  it('refuses cooking without a log, and takes it with one', async () => {
    const store = open('week');
    const batchId = uncooked(store);
    await expect(store.change(cook(batchId, []))).rejects.toThrow(/day/);
    const log = { batchId, group: null, cookedOn: FAKE_TODAY, netGrams: null, potId: null };
    await store.change(cook(batchId, [log]));
    expect(store.read().plans[0]!.batches.find((b) => b.id === batchId)!.cooked).toBe(true);
  });

  it('does not remove a row of the plan, and adds an id only once', async () => {
    const store = open('week');
    const [row] = store.read().list;
    const remove: Change = { opId: 'r', kind: 'saveItems', add: [], remove: [row!.id] };
    await expect(store.change(remove)).rejects.toThrow(/plan/);
    const item = { ...row!, id: 'typed', source: 'manual' as const, text: 'Paper', ingredientId: null };
    const before = store.read().list.length;
    for (const opId of ['a', 'b']) await store.change({ opId, kind: 'saveItems', add: [item], remove: [] });
    expect(store.read().list.length).toBe(before + 1);
  });

  it('refuses undo only where the same rows changed since', async () => {
    const store = open('week');
    await store.change(tick(store, 'a'));
    await store.change(tick(store, 'b', 1));
    await store.change({ opId: 'u', kind: 'undo', of: 'a' });
    await store.change({ ...tick(store, 'c', 1), packs: null } as Change);
    await expect(store.change({ opId: 'v', kind: 'undo', of: 'b' })).rejects.toThrow('changedSince');
    await expect(store.change({ opId: 'w', kind: 'undo', of: 'nothing' })).rejects.toThrow('unknown');
  });

  it('keeps silent rows and "I am…" when a step is undone', async () => {
    const store = open('secondPhone');
    await store.change(pot('p', 'pot-a', 'One'));
    await store.change(pot('q', 'pot-b', 'Quiet', true));
    expect(await store.claim('person-b')).toBe(true);
    await store.change({ opId: 'u', kind: 'undo', of: 'p' });
    expect(store.read().pots.map((p) => p.id)).toContain('pot-b');
    expect(store.read().pots.map((p) => p.id)).not.toContain('pot-a');
    expect(store.read().me).toBe('person-b');
  });
});
