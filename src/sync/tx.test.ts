import { describe, expect, it } from 'vitest';
import { mergeRow, type StoredRow } from './merge.ts';
import { createClock, makeStamp, parseStamp } from './stamp.ts';
import type { TableName } from './tables.ts';
import { runEdit, undoChanges, type Change, type Tx } from './tx.ts';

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
    undo(step: Change[]): Change[] {
      const changes = undoChanges(step, reader, clock)!;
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

  it('go just after a stored time that is ahead of this phone’s', () => {
    const p = phone();
    p.edit((tx) => tx.put('pots', 'one', { name: 'One' }));
    const ahead = (rankOfName: 0 | 1, time: number) => {
      const row = p.rows.get('pots/one')!;
      const name = makeStamp(rankOfName, time, 'bbbbbbbb', 3);
      p.rows.set('pots/one', { ...row, stamps: { ...row.stamps, name } });
    };
    const ms = () => parseStamp(p.rows.get('pots/one')!.stamps.name)!.ms;
    ahead(1, 9_000_000);
    p.edit((tx) => tx.put('pots', 'one', { name: 'Two' }));
    expect(ms()).toBe(9_000_001);
    // Written twice in one edit: one time, the last value.
    p.edit((tx) => {
      tx.put('pots', 'one', { name: 'Three' });
      tx.put('pots', 'one', { name: 'Four' });
    });
    expect(p.rows.get('pots/one')!.name).toBe('Four');
    expect(ms()).toBeGreaterThan(9_000_001);
    // The app's own change goes over its own kind, never over a person's.
    ahead(1, 9_400_000);
    expect(p.edit((tx) => tx.auto((a) => a.put('pots', 'one', { name: 'App' })))).toEqual([]);
    ahead(0, 9_500_000);
    p.edit((tx) => tx.auto((a) => a.put('pots', 'one', { name: 'App' })));
    expect(p.rows.get('pots/one')!.name).toBe('App');
    expect(ms()).toBe(9_500_001);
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

describe('what the app works out from a value', () => {
  const pot = () => {
    const p = phone();
    const step = p.edit((tx) =>
      tx.put('batches', 'b', { planId: 'p', recipeId: 'r', scale: 1, cookDate: '2027-01-04' }),
    );
    return { p, step, row: () => p.rows.get('batches/b')! };
  };
  const swaps = { milk: 'milk-lactose-free' };

  it('is written with the time of the value, counted on, and leaves `life` alone', () => {
    const { p, row } = pot();
    const before = row().stamps;
    p.edit((tx) => tx.follow('batches', 'b', { swaps }));
    const then = parseStamp(before.what)!;
    expect(parseStamp(row().stamps.what)).toMatchObject({ ms: then.ms, counter: then.counter + 1 });
    // A removal made meanwhile on the other phone is not outdone.
    expect(row().stamps.life).toBe(before.life);
    expect(row().swaps).toEqual(swaps);
  });

  it('does not stand in the way of Undo, however often it was worked out', () => {
    const { p, step, row } = pot();
    p.edit((tx) => tx.follow('batches', 'b', { swaps }));
    p.edit((tx) => tx.follow('batches', 'b', { swaps: null }));
    p.undo(step);
    expect(row().deleted).toBe(true);
  });

  it('is not what a person wrote later, which Undo keeps', () => {
    const { p, step, row } = pot();
    p.edit((tx) => tx.follow('batches', 'b', { swaps }));
    p.edit((tx) => tx.put('batches', 'b', { scale: 2 }));
    expect(undoChanges(step, { read: () => row(), rows: () => [row()] }, createClock('bbbbbbbb'))).toBeNull();
  });

  it('stands in the way of no Undo of a row that was there, unlike a person’s later change', () => {
    const { p, row } = pot();
    const step = p.edit((tx) => tx.put('batches', 'b', { scale: 2 }));
    const store = { read: () => row(), rows: () => [row()] };
    p.edit((tx) => tx.follow('batches', 'b', { swaps }));
    expect(undoChanges(step, store, createClock('bbbbbbbb'))).not.toBeNull();
    p.edit((tx) => tx.put('batches', 'b', { scale: 3 }));
    expect(undoChanges(step, store, createClock('bbbbbbbb'))).toBeNull();
  });

  /** A step that changed something else, and with it the products of the pot. */
  const withProducts = () => {
    const made = pot();
    const step = made.p.edit((tx) => {
      tx.put('pots', 'one', { name: 'One' });
      tx.follow('batches', 'b', { swaps });
    });
    return { ...made, step };
  };

  it('is put back by Undo as worked out, which a change on its way beats', () => {
    const { p, step, row } = withProducts();
    const life = row().stamps.life;
    const then = parseStamp(row().stamps.what)!;
    p.undo(step);
    expect(row().swaps).toBeNull();
    expect(parseStamp(row().stamps.what)).toMatchObject({ ms: then.ms, counter: then.counter + 1 });
    expect(row().stamps.life).toBe(life);
  });

  it('stays where somebody has changed the row since, and the rest is undone', () => {
    const { p, step, row } = withProducts();
    p.edit((tx) => tx.put('batches', 'b', { cookedOn: '2027-01-04' }));
    p.undo(step);
    expect(row()).toMatchObject({ swaps, cookedOn: '2027-01-04' });
    expect(p.rows.get('pots/one')!.deleted).toBe(true);
  });
});

describe('undo of an automatic step', () => {
  it('leaves `life` alone, so that what was removed since stays removed', () => {
    const p = phone();
    p.edit((tx) => tx.auto((a) => a.put('pots', 'one', { name: 'One', emptyG: 1 })));
    const step = p.edit((tx) => tx.auto((a) => a.put('pots', 'one', { emptyG: 2 })));
    p.edit((tx) => tx.remove('pots', 'one'));
    const removed = p.rows.get('pots/one')!;
    const [change] = p.undo(step);
    expect(change!.after).toMatchObject({ emptyG: 1, deleted: true });
    expect(change!.after.stamps.life).toBe(removed.stamps.life);
    expect(change!.groups).not.toContain('life');
    // The server, which has the removal, ends with the same row.
    expect(mergeRow('pots', removed, change!.after)).toEqual(change!.after);
  });
});

describe('merge groups', () => {
  it('keeps "checked" when a later "No thanks" comes from the other phone', () => {
    const [mine, theirs] = [phone('aaaaaaaa'), phone('bbbbbbbb')];
    mine.edit((tx) => tx.put('weight_prefs', 'w', { personId: 'p', enabled: true }));
    theirs.rows.set('weight_prefs/w', mine.rows.get('weight_prefs/w')!);
    mine.edit((tx) => tx.put('weight_prefs', 'w', { checkedKg: 70, checkedOn: '2027-01-04' }));
    // Later, on the phone that has not heard of it.
    theirs.edit((tx) => tx.put('pots', 'one', { name: 'One' }));
    theirs.edit((tx) => tx.put('weight_prefs', 'w', { declinedOn: '2027-01-05' }));
    const merged = mergeRow(
      'weight_prefs',
      mine.rows.get('weight_prefs/w'),
      theirs.rows.get('weight_prefs/w')!,
    );
    expect(merged).toMatchObject({ declinedOn: '2027-01-05', checkedKg: 70, checkedOn: '2027-01-04' });
  });

  it('never joins the weight of one check with the day of another', () => {
    const [mine, theirs] = [phone('aaaaaaaa'), phone('bbbbbbbb')];
    mine.edit((tx) => tx.put('weight_prefs', 'w', { personId: 'p', checkedKg: 70, checkedOn: '2027-01-04' }));
    theirs.rows.set('weight_prefs/w', mine.rows.get('weight_prefs/w')!);
    // One phone only corrects the weight, the other one later stores a new check.
    mine.edit((tx) => tx.put('weight_prefs', 'w', { checkedKg: 71 }));
    theirs.edit((tx) => tx.put('pots', 'one', { name: 'One' }));
    theirs.edit((tx) => tx.put('weight_prefs', 'w', { checkedOn: '2027-03-01' }));
    const [a, b] = [mine.rows.get('weight_prefs/w')!, theirs.rows.get('weight_prefs/w')!];
    const pairs = [a, b].map(({ checkedKg, checkedOn }) => ({ checkedKg, checkedOn }));
    for (const merged of [mergeRow('weight_prefs', a, b), mergeRow('weight_prefs', b, a)]) {
      expect(pairs).toContainEqual({ checkedKg: merged.checkedKg, checkedOn: merged.checkedOn });
    }
  });
});
