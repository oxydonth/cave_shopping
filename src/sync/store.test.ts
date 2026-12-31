// The phone's store: what is kept, what a newer or an older app may do with it,
// and that two tabs see each other's changes.
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import type { StoredRow } from './merge.ts';
import { STORE_VERSION } from './store-version.ts';
import { openDatabase, openStore, upgradeStore, type Store } from './store.ts';

let stores = 0;
const fresh = () => `store-${++stores}`;
const device = () => '0a1b2c3d';

const row = (id: string): StoredRow => ({ id, deleted: false, stamps: {} });
const add = (store: Store, id: string) =>
  store.change((draft) => draft.put({ table: 'pots', row: row(id), dirty: true, unsent: ['name'] }, true));
const ids = (store: Store) => [...store.contents.records.values()].map((r) => r.id);

/** The layout as the database tells it: its stores and their keys. */
async function layout(name: string) {
  const db = await openDatabase(name);
  const names = [...db.objectStoreNames].sort();
  const tx = db.transaction(names);
  const found = names.map((store) => {
    const { keyPath, autoIncrement, indexNames } = tx.objectStore(store);
    return { store, keyPath, autoIncrement, indexes: [...indexNames] };
  });
  db.close();
  return found;
}

describe('the store', () => {
  it('has the layout of its version: whoever changes it raises the version', async () => {
    expect({ version: STORE_VERSION, stores: await layout(fresh()) }).toEqual({
      version: 1,
      stores: [
        { store: 'kv', keyPath: null, autoIncrement: false, indexes: [] },
        { store: 'rejected', keyPath: ['table', 'id'], autoIncrement: false, indexes: [] },
        { store: 'rows', keyPath: ['table', 'id'], autoIncrement: false, indexes: [] },
        { store: 'undo', keyPath: 'n', autoIncrement: false, indexes: [] },
      ],
    });
  });

  it('keeps the entries over a restart and an upgrade', async () => {
    const name = fresh();
    const first = await openStore(device, name);
    await add(first, 'one');
    first.close();
    // As the next version will open it.
    const next = await openDB(name, STORE_VERSION + 1, {
      upgrade: (db, from) => upgradeStore(db, from),
    });
    expect((await next.getAll('rows')).map((r) => (r as { id: string }).id)).toEqual(['one']);
    next.close();
  });

  it('changes nothing for an app older than the store', async () => {
    const name = fresh();
    const first = await openStore(device, name);
    await add(first, 'one');
    first.close();
    const newer = await openDB(name, STORE_VERSION + 1, {});
    newer.close();
    const old = await openStore(device, name);
    expect(old.outdated).toBe(true);
    expect(ids(old)).toEqual([]);
    await expect(add(old, 'two')).rejects.toMatchObject({ name: 'VersionError' });
    await expect(old.look()).rejects.toMatchObject({ name: 'VersionError' });
    // Nor deleted: what is in it is the newer app's.
    await expect(old.destroy()).rejects.toThrow('newer app');
    old.close();
    const still = await openDB(name);
    expect((await still.getAll('rows')).length).toBe(1);
    expect(still.version).toBe(STORE_VERSION + 1);
    still.close();
  });

  it('makes way for a newer app in another tab, and says so', async () => {
    const name = fresh();
    const store = await openStore(device, name);
    await add(store, 'one');
    let told = 0;
    store.onOutdated(() => told++);
    const newer = await openDB(name, STORE_VERSION + 1, {
      upgrade: (db, from) => upgradeStore(db, from),
    });
    expect([store.outdated, told]).toEqual([true, 1]);
    await expect(add(store, 'two')).rejects.toMatchObject({ name: 'VersionError' });
    // Kept in memory; the engine shows none of it.
    expect(ids(store)).toEqual(['one']);
    expect((await newer.getAll('rows')).length).toBe(1);
    newer.close();
    store.close();
  });

  it('shows one tab what another has changed, with the next change', async () => {
    const name = fresh();
    const one = await openStore(device, name);
    const two = await openStore(device, name);
    await add(one, 'from one');
    await add(two, 'from two');
    expect(ids(two).sort()).toEqual(['from one', 'from two']);
    await one.change(() => {});
    expect(ids(one).sort()).toEqual(['from one', 'from two']);
    one.close();
    two.close();
  });

  it('stores all of a change or nothing, and shows what is stored', async () => {
    const name = fresh();
    const store = await openStore(device, name);
    await add(store, 'kept');
    await expect(
      store.change((draft) => {
        draft.put({ table: 'pots', row: row('half'), dirty: true, unsent: [] }, true);
        draft.meta({ cursor: 7 });
        throw new Error('stopped half way');
      }),
    ).rejects.toThrow('half way');
    expect(ids(store)).toEqual(['kept']);
    expect(store.contents.meta.cursor).toBe(0);
    store.close();
    const again = await openStore(device, name);
    expect(ids(again)).toEqual(['kept']);
    again.close();
  });
});
