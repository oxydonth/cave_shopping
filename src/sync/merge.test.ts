import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { mergeRow, type StoredRow } from './merge.ts';
import { makeStamp, type Rank } from './stamp.ts';

const at = (ms: number, rank: Rank = 1, device = 'aaaaaaaa') => makeStamp(rank, ms, device);

const batch = (over: Partial<StoredRow>, stamps: Record<string, string>): StoredRow => ({
  id: 'b',
  deleted: false,
  planId: 'p',
  recipeId: 'r1',
  scale: 1,
  cookedOn: null,
  cookDate: '2027-01-04',
  ...over,
  stamps,
});

describe('mergeRow', () => {
  it('takes each group with the higher stamp and keeps fixed columns', () => {
    const mine = batch({ recipeId: 'r2' }, { what: at(5), when: at(1), life: at(5) });
    const theirs = batch({ cookDate: '2027-01-05', planId: 'x' }, { what: at(1), when: at(7), life: at(7) });
    const merged = mergeRow('batches', mine, theirs);
    expect(merged).toMatchObject({ recipeId: 'r2', cookDate: '2027-01-05', planId: 'p' });
    expect(merged.stamps).toEqual({ what: at(5), when: at(7), life: at(7) });
  });

  it('returns the old row itself when nothing advances', () => {
    const row = batch({}, { what: at(5), when: at(5), life: at(5) });
    expect(mergeRow('batches', row, batch({ recipeId: 'r9' }, { what: at(5), when: at(4) }))).toBe(row);
  });

  it('lets a missing stamp lose on both sides', () => {
    const merged = mergeRow(
      'batches',
      batch({ recipeId: 'r1' }, { life: at(1) }),
      batch({ recipeId: 'r2' }, { what: at(1, 0), life: at(1) }),
    );
    expect(merged.recipeId).toBe('r2');
    expect(mergeRow('batches', merged, batch({ recipeId: 'r3' }, {}))).toBe(merged);
  });

  it('keeps columns and stamps the app does not know from the server row', () => {
    const server = batch({ newColumn: 7 }, { what: at(1), newGroup: at(3), life: at(1) });
    const mine = batch({ recipeId: 'r2' }, { what: at(2), life: at(2) });
    const merged = mergeRow('batches', server, mine);
    expect(merged).toMatchObject({ newColumn: 7, recipeId: 'r2' });
    expect(merged.stamps.newGroup).toBe(at(3));
    const unknownTable = batch({}, {});
    expect(mergeRow('from_a_newer_app', mine, unknownTable)).toBe(unknownTable);
  });

  it('gives the same groups in any order and again', async () => {
    const stamp = fc.record({ ms: fc.nat(5), rank: fc.constantFrom<Rank>(0, 1, 2), side: fc.nat(1) });
    const row = fc.record({ what: stamp, when: stamp, life: stamp, lacks: fc.boolean() }).map((g) => {
      const value = (s: { ms: number; rank: Rank; side: number }) => at(s.ms, s.rank, `0000000${s.side}`);
      // `swaps` and `swapsFor` came later: a change of side 0 is an older app's, which says nothing about it. Its
      // row lacks the column on that phone, and has null as the server gives it.
      const swaps = g.what.side === 1 ? value(g.what) : null;
      return batch(
        {
          recipeId: value(g.what),
          cookDate: value(g.when),
          deleted: g.life.side === 1,
          ...(swaps === null && g.lacks ? {} : { swaps, swapsFor: swaps }),
        },
        { what: value(g.what), when: value(g.when), life: value(g.life) },
      );
    });
    // A column that a row lacks means null.
    const read = (merged: StoredRow) => ({ swaps: null, swapsFor: null, ...merged });
    // Equal stamps mean equal values: they come from the same change.
    const consistent = (a: StoredRow, b: StoredRow) =>
      a.stamps.life !== b.stamps.life || a.deleted === b.deleted;
    await fc.assert(
      fc.property(row, row, row, (a, b, c) => {
        fc.pre(consistent(a, b) && consistent(b, c) && consistent(a, c));
        const ab = mergeRow('batches', a, b);
        expect(read(mergeRow('batches', b, a))).toEqual(read(ab));
        expect(mergeRow('batches', ab, b)).toBe(ab);
        expect(read(mergeRow('batches', mergeRow('batches', a, b), c))).toEqual(
          read(mergeRow('batches', a, mergeRow('batches', b, c))),
        );
      }),
    );
  });
});
