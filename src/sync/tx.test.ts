import { describe, expect, it } from 'vitest';
import type { StoredRow } from './merge.ts';
import { createClock, parseStamp } from './stamp.ts';
import type { TableName } from './tables.ts';
import { runEdit, type Change, type Tx } from './tx.ts';

/** A store of rows and a phone that edits them. */
function phone(device = 'aaaaaaaa') {
  let time = 1000;
  const clock = createClock(device, () => (time += 1000));
  const rows = new Map<string, StoredRow>();
  const reader = {
    read: (table: TableName, id: string) => rows.get(`${table}/${id}`),
    rows: (table: TableName) => [...rows].filter(([k]) => k.startsWith(`${table}/`)).map(([, v]) => v),
  };
  return {
    rows,
    edit(fn: (tx: Tx) => void): Change[] {
      const changes = runEdit(reader, clock, fn);
      for (const c of changes) rows.set(`${c.table}/${c.id}`, c.after);
      return changes;
    },
  };
}

const rank = (row: StoredRow, group: string) => parseStamp(row.stamps[group])!.rank;

describe('stamps of an edit', () => {
  it('share one time and mark the row as there', () => {
    const p = phone();
    const [a, b] = p.edit((tx) => {
      tx.put('pots', 'one', { name: 'One', emptyG: 1 });
      tx.put('pots', 'two', { name: 'Two' });
    });
    expect(new Set([...Object.values(a!.after.stamps), ...Object.values(b!.after.stamps)]).size).toBe(1);
    expect(b!.after.stamps.weight).toBeUndefined();
    const life = a!.after.stamps.life!;
    p.edit((tx) => tx.put('pots', 'one', { emptyG: 2 }));
    expect(p.rows.get('pots/one')!.stamps.life! > life).toBe(true);
    expect(p.rows.get('pots/one')!.stamps.name).toBe(a!.after.stamps.name);
  });

  it('change nothing where the values are the same', () => {
    const p = phone();
    p.edit((tx) => tx.put('pots', 'one', { name: 'One' }));
    expect(p.edit((tx) => tx.put('pots', 'one', { name: 'One' }))).toEqual([]);
  });

  it('bring a removed row back, even with unchanged values', () => {
    const p = phone();
    p.edit((tx) => tx.put('pots', 'one', { name: 'One' }));
    p.edit((tx) => tx.remove('pots', 'one'));
    p.edit((tx) => tx.put('pots', 'one', { name: 'One' }));
    expect(p.rows.get('pots/one')!.deleted).toBe(false);
  });

  it('never touch life in an automatic change of an existing row', () => {
    const p = phone();
    p.edit((tx) => tx.auto((a) => a.put('pots', 'one', { name: 'One' })));
    const row = p.rows.get('pots/one')!;
    expect(rank(row, 'life')).toBe(0);
    const [change] = p.edit((tx) => tx.auto((a) => a.put('pots', 'one', { name: 'Two' })));
    expect(change!.groups).toEqual(['name']);
    expect(change!.after.stamps.life).toBe(row.stamps.life);
    expect(rank(change!.after, 'name')).toBe(0);
  });

  it('take over the rank they see, so that who sees "cooked" can take it back', () => {
    const p = phone();
    p.edit((tx) => tx.put('batches', 'b', { planId: 'p', recipeId: 'r', scale: 1, cookDate: '2027-01-04' }));
    const log = { batchId: 'b', group: null, cookedOn: '2027-01-04', netGrams: 1, potId: null };
    p.edit((tx) => tx.cookBatch('b', [log], []));
    expect(rank(p.rows.get('batches/b')!, 'what')).toBe(2);
    p.edit((tx) => tx.put('batches', 'b', { cookedOn: null }));
    expect(p.rows.get('batches/b')!.cookedOn).toBeNull();
    expect(rank(p.rows.get('batches/b')!, 'what')).toBe(2);
    expect(rank(p.rows.get('batches/b')!, 'when')).toBe(1);
  });

  it('give a new lot’s fields the lowest time', () => {
    const p = phone();
    const [change] = p.edit((tx) =>
      tx.put(
        'stock_lots',
        {
          ingredientId: 'rice',
          origin: 'bought',
          ref: 'r',
          number: 1,
          fromLot: null,
          gotOn: '2027-01-04',
          packGrams: 500,
        },
        { place: 'cupboard' },
      ),
    );
    expect(change!.after.stamps).toEqual({
      place: '0-0000000000000-0000-aaaaaaaa',
      life: '0-0000000000000-0000-aaaaaaaa',
    });
  });
});
