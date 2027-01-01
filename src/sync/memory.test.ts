// privacy: sample-data
import { describe, expect, it } from 'vitest';
import type { WeekPlan, Write } from '../domain/types.ts';
import { rowId } from './ids.ts';
import { openMemorySync, type MemorySync, type Sample, type SampleRow } from './memory.ts';
import type { SyncData } from './map.ts';
import { SAMPLE_IDS as ids, sampleRows } from './sample.ts';
import { FIELDS, TABLE_NAMES } from './tables.ts';

const open = (over: Sample = {}) => openMemorySync({ me: ids.personA, rows: sampleRows(), ...over });
const sizeOf = (value: unknown) =>
  value instanceof Map ? value.size : Array.isArray(value) ? value.length : value === null ? 0 : 1;

/** A clock that moves a second with every look. */
const ticking = () => {
  let time = Date.parse('2027-01-04T10:00:00Z');
  return () => (time += 1000);
};

describe('the snapshot', () => {
  it('has something in every field', () => {
    const data = open().snapshot();
    for (const [field, value] of Object.entries(data)) {
      if (field === 'own') {
        for (const part of Object.values(value as SyncData['own'])) expect(sizeOf(part)).toBeGreaterThan(0);
      } else expect(sizeOf(value), field).toBeGreaterThan(0);
    }
    expect(data.people).toHaveLength(2);
    expect(data.lookupAsked && data.settings.onlineLookup && data.keepsWeight).toBe(true);
    expect(data.plans[0]).toMatchObject({
      batches: [{ cooked: true }],
      meals: [{ without: ['parsley'] }],
      guests: [{ servings: 1 }],
    });
    expect(data.receipts[0]!.lines).toHaveLength(1);
  });

  it('gets the row of every table into its field', () => {
    const full = open().snapshot();
    for (const table of TABLE_NAMES) {
      const rows = sampleRows().filter((row) => row.table !== table);
      const without = openMemorySync({ me: ids.personA, rows }).snapshot();
      expect(without[FIELDS[table]], table).not.toEqual(full[FIELDS[table]]);
    }
  });

  it('leaves out deleted, dropped and withdrawn rows', () => {
    const gone = (table: SampleRow['table'], patch: object) =>
      sampleRows()
        .filter((row) => row.table === table)
        .map((row) => ({ ...row, patch: { ...row.patch, ...patch } }));
    const rows = [
      ...gone('pots', { deleted: true }),
      ...gone('list_items', { dropped: true, checked: false }),
      ...gone('offers', { withdrawn: true }),
      ...gone('stock_moves', { deleted: true }),
    ];
    const data = openMemorySync({ rows }).snapshot();
    expect(data.pots).toEqual([]);
    expect(data.list).toEqual([]);
    expect(data.offers).toEqual([]);
    expect(data.moves).toMatchObject([{ deleted: true }]);
    const bought = openMemorySync({ rows: gone('list_items', { dropped: true, checked: true }) }).snapshot();
    expect(bought.list).toHaveLength(1);
  });

  it('keeps the identity of fields whose tables did not change', async () => {
    const sync = open();
    const before = sync.snapshot();
    expect(sync.snapshot()).toBe(before);
    await sync.edit('op', (tx) => tx.put('pots', ids.pot, { name: 'Red pot' }));
    const after = sync.snapshot();
    expect(after).not.toBe(before);
    expect(after.pots).not.toBe(before.pots);
    expect(after.plans).toBe(before.plans);
    expect(after.people).toBe(before.people);
  });

  it('shows the other person’s weight only while shared', () => {
    const other: SampleRow = {
      table: 'weight_entries',
      patch: { personId: ids.personB, date: '2027-01-04', kg: 72 },
    };
    const share = (shared: boolean): SampleRow => ({
      table: 'person_shares',
      patch: { personId: ids.personB, tableName: 'weight_entries', shared },
    });
    const sync = open({ rows: [...sampleRows(), other, share(false)] });
    expect(sync.snapshot().weight.map((w) => w.personId)).toEqual([ids.personA]);
    sync.receive([share(true)]);
    expect(sync.snapshot().weight).toHaveLength(2);
    sync.receive([share(false)]);
    expect(sync.snapshot().weight).toHaveLength(1);
  });

  it('counts typed offers alone as partly covered until confirmed', () => {
    const typed = (confirmed: boolean): SampleRow => ({
      table: 'manual_coverage',
      patch: { chain: 'shop-b', validOn: '2027-01-04', status: 'complete', confirmed, checkedAt: 'x' },
    });
    const status = (rows: SampleRow[]) => openMemorySync({ rows }).snapshot().coverage[0]!.status;
    expect(status([typed(false)])).toBe('partial');
    expect(status([typed(true)])).toBe('complete');
  });
});

describe('an edit', () => {
  const plan: WeekPlan = {
    id: '00000000-0000-4000-8000-000000000101',
    weekStart: '2027-01-03',
    shoppingDay: '2027-01-04',
    batches: [
      { id: '00000000-0000-4000-8000-000000000102', recipeId: 'soup', scale: 1, cookDate: '2027-01-05' },
    ],
    meals: [{ personId: ids.personA, date: '2027-01-05', slot: 'dinner', kind: 'batch', share: 0.5 }],
    guests: [],
  };

  it('is stored whole or not at all', async () => {
    const sync = open();
    const before = sync.snapshot();
    await expect(
      sync.edit('op', (tx) => {
        tx.put('pots', {}, { name: 'New', emptyG: 1 });
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(sync.snapshot()).toBe(before);
  });

  it('gives a derived row the id the other phone gives it', async () => {
    const sync = open();
    let id = '';
    await sync.edit('op', (tx) => {
      id = tx.put('settings', { key: 'freezerGrams' }, { value: 3000 });
    });
    expect(id).toBe(rowId('settings', { key: 'freezerGrams' }));
    expect(sync.snapshot().settings.freezerGrams).toBe(3000);
  });

  it('refuses unknown columns, changed fixed ones and tables the server writes', async () => {
    const sync = open();
    const refused = (fn: Parameters<MemorySync['edit']>[1]) => expect(sync.edit('op', fn)).rejects.toThrow();
    await refused((tx) => tx.put('pots', ids.pot, { colour: 'red' } as object));
    await refused((tx) => tx.put('week_plans', ids.plan, { weekStart: '2027-02-07' }));
    await refused((tx) => tx.put('offers', ids.offer, { priceCents: 1 }));
    await refused((tx) => tx.put('person_shares', {}, { shared: true }));
  });

  it('removes NUL and half characters from all text', async () => {
    const sync = open();
    await sync.edit('op', (tx) => tx.put('pots', ids.pot, { name: 'a\u0000b\ud83dc\ude00d \ud83d\ude00' }));
    expect(sync.snapshot().pots[0]!.name).toBe('abcd \ud83d\ude00');
  });

  it('saves a week, chooses it and removes what the new version lacks', async () => {
    const sync = open({ now: ticking() });
    await sync.edit('save', (tx) => tx.saveWeek(plan, ['shop-a']));
    let data = sync.snapshot();
    expect(data.planInfo.get(plan.id)).toMatchObject({ chains: ['shop-a'], chosen: true });
    expect(data.planInfo.get(ids.plan)!.chosen).toBe(false);
    expect(sync.state().planConflicts).toEqual([]);
    await sync.edit('again', (tx) => tx.saveWeek({ ...plan, meals: [] }, ['shop-a']));
    data = sync.snapshot();
    expect(data.plans.find((p) => p.id === plan.id)!.meals).toEqual([]);
    expect(data.plans.find((p) => p.id === plan.id)!.batches).toHaveLength(1);
  });

  it('keeps two chosen plans as a conflict until one is chosen', async () => {
    const sync = open();
    sync.receive([
      { table: 'week_plans', id: plan.id, patch: { weekStart: '2027-01-03', chosen: true, chains: [] } },
    ]);
    expect(sync.state().planConflicts).toEqual([
      { weekStart: '2027-01-03', planIds: [plan.id, ids.plan].sort() },
    ]);
    await sync.edit('choose', (tx) => tx.choosePlan(ids.plan));
    expect(sync.state().planConflicts).toEqual([]);
    expect(sync.snapshot().planInfo.get(ids.plan)!.chosen).toBe(true);
  });

  it('never lets an automatic change beat a person’s', async () => {
    const sync = open();
    const item = () => sync.snapshot().list.find((i) => i.id === ids.item)!;
    await sync.edit('hand', (tx) => tx.put('list_items', ids.item, { neededG: 100 }));
    await sync.edit('auto', (tx) => tx.auto((a) => a.put('list_items', ids.item, { neededG: 900 })), {
      silent: true,
    });
    expect(item().neededGrams).toBe(100);
  });

  it('lets the app drop a list row, which stays visible while ticked', async () => {
    const sync = open({ rows: [] });
    const auto = (fn: Parameters<MemorySync['edit']>[1]) =>
      sync.edit('auto', (tx) => tx.auto(fn), { silent: true });
    let id = '';
    await auto((tx) => {
      id = tx.put(
        'list_items',
        { planId: 'p', source: 'plan', list: 'week', part: 1, ingredientId: 'rice' },
        {},
      );
    });
    await auto((tx) => tx.remove('list_items', id));
    expect(sync.snapshot().list).toEqual([]);
    await auto((tx) => tx.put('list_items', id, { dropped: false }));
    await sync.edit('tick', (tx) => tx.put('list_items', id, { checked: true }));
    await auto((tx) => tx.remove('list_items', id));
    expect(sync.snapshot().list).toHaveLength(1);
    await expect(sync.edit('op', (tx) => tx.remove('list_items', id))).rejects.toThrow('plan');
    await expect(auto((tx) => tx.remove('pots', id))).resolves.toBeUndefined();
    await expect(sync.edit('op', (tx) => tx.auto((a) => a.remove('pots', ids.pot)))).resolves.toBeUndefined();
  });

  it('refuses an automatic removal outside the list', async () => {
    const sync = open();
    await expect(sync.edit('op', (tx) => tx.auto((a) => a.remove('pots', ids.pot)))).rejects.toThrow('list');
  });

  it('brings a removed row back when it is edited later, but not by the app itself', async () => {
    const sync = open();
    await sync.edit('gone', (tx) => tx.remove('pots', ids.pot));
    await sync.edit('auto', (tx) => tx.auto((a) => a.put('pots', ids.pot, { emptyG: 1 })));
    expect(sync.snapshot().pots).toEqual([]);
    await sync.edit('edit', (tx) => tx.put('pots', ids.pot, { name: 'Back' }));
    expect(sync.snapshot().pots).toMatchObject([{ name: 'Back' }]);
  });

  it('empties a removed weigh-in', async () => {
    const sync = open();
    const id = rowId('weight_entries', { personId: ids.personA, date: '2027-01-04' });
    await sync.edit('gone', (tx) => tx.remove('weight_entries', id), { silent: true });
    expect(sync.snapshot().weight).toEqual([]);
    const file = await sync.exportOwn();
    expect(await file.text()).not.toContain('61.5');
  });

  it('never changes a stock lot by creating it again', async () => {
    const sync = open({ rows: [] });
    const lot = {
      ingredientId: 'rice',
      origin: 'bought',
      ref: ids.item,
      number: 1,
      fromLot: null,
      gotOn: '2027-01-04',
      packGrams: 500,
      place: 'cupboard',
    } as const;
    const create = () => sync.edit('new', (tx) => tx.put('stock_lots', lot, {}));
    await create();
    const id = rowId('stock_lots', lot);
    await sync.edit('move', (tx) => tx.put('stock_lots', id, { place: 'freezer' }));
    await create();
    expect(sync.snapshot().lots).toMatchObject([{ id, place: 'freezer' }]);
    await sync.edit('gone', (tx) => tx.remove('stock_lots', id));
    await create();
    expect(sync.snapshot().lots).toMatchObject([{ place: 'freezer' }]);
  });

  it('finishes shopping and cooks with the stock writes in one step', async () => {
    const sync = open({ rows: [], now: ticking() });
    const move = (op: string): Write => ({
      table: 'stock_moves',
      id: rowId('stock_moves', { lotId: ids.lot, kind: 'use', ref: ids.batch, op }),
      patch: { lotId: ids.lot, kind: 'use', ref: ids.batch, op, toLot: null, grams: 100, rough: false },
    });
    sync.receive([
      ...sampleRows().filter((r) => r.table === 'batches'),
      {
        table: 'list_items',
        id: ids.item,
        patch: { source: 'manual', list: 'week', part: 1, chain: 'shop-b' },
      },
    ]);
    await sync.edit('shop', (tx) =>
      tx.finishShopping([{ id: ids.item, chain: null, trip: 2 }], '2027-01-05', [move('a')]),
    );
    expect(sync.snapshot().list).toMatchObject([
      { chain: 'shop-b', finished: { trip: 2, on: '2027-01-05' } },
    ]);
    await sync.edit('cook', (tx) =>
      tx.cookBatch(
        ids.batch,
        [{ batchId: ids.batch, group: null, cookedOn: '2027-01-05', netGrams: 900, potId: null }],
        [move('b')],
      ),
    );
    expect(sync.snapshot().cookLogs).toMatchObject([{ netGrams: 900 }]);
    expect(sync.snapshot().moves).toHaveLength(2);
  });
});

describe('undo', () => {
  it('takes a step back, once', async () => {
    const sync = open();
    await sync.edit('op', (tx) => {
      tx.put('pots', ids.pot, { name: 'Red pot' });
      tx.put('pots', {}, { name: 'Second', emptyG: 2 });
    });
    expect(await sync.undo('op')).toEqual({ ok: true });
    expect(sync.snapshot().pots).toMatchObject([{ name: 'Blue pot' }]);
    expect(await sync.undo('op')).toEqual({ ok: false, reason: 'unknown' });
  });

  it('refuses a group that somebody changed since, and changes nothing', async () => {
    const sync = open({ now: ticking() });
    await sync.edit('op', (tx) => {
      tx.put('pots', ids.pot, { name: 'Red pot' });
      tx.put('household_items', ids.note, { text: 'Paper' });
    });
    sync.receive([{ table: 'pots', id: ids.pot, patch: { name: 'Green pot' } }]);
    expect(await sync.undo('op')).toEqual({ ok: false, reason: 'changedSince' });
    expect(sync.snapshot().householdItems).toMatchObject([{ text: 'Paper' }]);
  });

  it('is not blocked by a later edit of another group', async () => {
    const sync = open();
    await sync.edit('op', (tx) => tx.put('pots', ids.pot, { name: 'Red pot' }));
    await sync.edit('later', (tx) => tx.put('pots', ids.pot, { emptyG: 5 }));
    expect(await sync.undo('op')).toEqual({ ok: true });
    expect(sync.snapshot().pots).toMatchObject([{ name: 'Blue pot', emptyGrams: 5 }]);
  });

  it('keeps the last 20 steps and none of a silent one', async () => {
    const sync = open();
    await sync.edit('silent', (tx) => tx.put('pots', ids.pot, { name: 'Quiet' }), { silent: true });
    expect(await sync.undo('silent')).toEqual({ ok: false, reason: 'unknown' });
    for (let i = 0; i <= 20; i++) await sync.edit(`op${i}`, (tx) => tx.put('pots', ids.pot, { emptyG: i }));
    expect(await sync.undo('op0')).toEqual({ ok: false, reason: 'unknown' });
    expect(await sync.undo('op20')).toEqual({ ok: true });
  });

  it('leaves a lot that the step created, and takes its movement back', async () => {
    const sync = open({ rows: [] });
    await sync.edit('op', (tx) => {
      for (const row of sampleRows().filter((r) => r.table === 'stock_lots' || r.table === 'stock_moves')) {
        tx.put(row.table, row.id ?? {}, row.patch);
      }
    });
    await sync.undo('op');
    expect(sync.snapshot().lots).toHaveLength(1);
    expect(sync.snapshot().moves).toMatchObject([{ deleted: true }]);
  });
});

describe('edits next to the other phone', () => {
  const rice = { planId: 'p', source: 'plan', list: 'week', part: 1, ingredientId: 'rice' } as const;
  let riceId = '';
  const need = (neededG: number) => (tx: Parameters<Parameters<MemorySync['edit']>[1]>[0]) =>
    tx.auto((a) => {
      riceId = a.put('list_items', rice, { text: 'Rice', packs: [], neededG, dropped: false });
    });
  const addMilk = async (sync: MemorySync) => {
    let id = '';
    await sync.edit('add', (tx) => {
      id = tx.put(
        'list_items',
        { source: 'manual', list: 'week', part: 1, planId: null },
        { text: 'Milk', packs: [] },
      );
    });
    return id;
  };
  const tick = (id: string): SampleRow => ({
    table: 'list_items',
    id,
    patch: { checked: true, checkedPacks: [{ grams: 1000, count: 1 }] },
  });

  it('keeps a person’s edit over a time that is ahead of this phone’s', async () => {
    const sync = open({ now: () => Date.parse('2027-01-05T10:00:00Z') });
    sync.receive([{ table: 'pots', id: ids.pot, patch: { name: 'Green pot' } }]);
    sync.receive([{ table: 'pots', id: ids.pot, patch: { name: 'Red pot' } }]);
    await sync.edit('op', (tx) => tx.put('pots', ids.pot, { name: 'Mine' }));
    expect(sync.snapshot().pots).toMatchObject([{ name: 'Mine' }]);
    expect(await sync.undo('op')).toEqual({ ok: true });
    expect(sync.snapshot().pots).toMatchObject([{ name: 'Red pot' }]);
  });

  it('drops a calculated row on undo, so that the next calculation brings it back', async () => {
    const sync = open({ rows: [], now: ticking() });
    await sync.edit('save', need(300));
    expect(await sync.undo('save')).toEqual({ ok: true });
    expect(sync.snapshot().list).toEqual([]);
    await sync.edit('again', need(300), { silent: true });
    expect(sync.snapshot().list).toMatchObject([{ neededGrams: 300 }]);
  });

  it('keeps calculated fields automatic when a mixed step is taken back', async () => {
    const sync = open({ rows: [], now: ticking() });
    await sync.edit('first', need(100), { silent: true });
    await sync.edit('mixed', (tx) => {
      tx.put('list_items', riceId, { checked: true });
      need(200)(tx);
    });
    expect(await sync.undo('mixed')).toEqual({ ok: true });
    expect(sync.snapshot().list).toMatchObject([{ neededGrams: 100, checked: false }]);
    await sync.edit('later', need(900), { silent: true });
    expect(sync.snapshot().list).toMatchObject([{ neededGrams: 900 }]);
  });

  it('does not take back a row the other phone has ticked since', async () => {
    const sync = open({ rows: [], now: ticking() });
    sync.receive([tick(await addMilk(sync))]);
    expect(await sync.undo('add')).toEqual({ ok: false, reason: 'changedSince' });
    expect(sync.snapshot().list).toMatchObject([{ text: 'Milk', checked: true }]);
  });

  it('takes back a calculated row the app has changed since, not one a person ticked', async () => {
    const sync = open({ rows: [], now: ticking() });
    await sync.edit('save', need(300));
    await sync.edit('again', need(400), { silent: true });
    expect(await sync.undo('save')).toEqual({ ok: true });
    expect(sync.snapshot().list).toEqual([]);
    const other = open({ rows: [], now: ticking() });
    await other.edit('save', need(300));
    other.receive([tick(riceId)]);
    expect(await other.undo('save')).toEqual({ ok: false, reason: 'changedSince' });
  });

  it('has one share for a person and a table, also when the server made it', async () => {
    const sync = open({ rows: sampleRows().filter((r) => r.table !== 'person_shares') });
    sync.receive([
      {
        table: 'person_shares',
        id: '00000000-0000-4000-8000-000000000901',
        patch: { personId: ids.personA, tableName: 'weight_entries', shared: true },
      },
    ]);
    await sync.setShare(false);
    expect(sync.snapshot().shares).toEqual([{ personId: ids.personA, shared: false }]);
  });
});

describe('exports', () => {
  const read = async (file: File) => ({ name: file.name, text: await file.text() });

  it('keep every weight out of the household file', async () => {
    const sync = open({ now: () => Date.parse('2027-01-04T23:30:00Z') });
    const { name, text } = await read(await sync.exportAll());
    expect(name).toBe('cave-shopping-household-2027-01-05.json');
    const file = JSON.parse(text) as { kind: string; tables: Record<string, unknown[]> };
    expect(file.kind).toBe('cave_shopping/household');
    // Indented, as the plan asks, so the text is found also by a plain search.
    expect(text).toContain('\n  "kind": "cave_shopping/household"');
    expect(Object.keys(file.tables).filter((t) => /weight|target/.test(t))).toEqual([]);
    // Not within an id, which is random and may well contain "171".
    const weight = /"kg"|heightCm|(?<![\w-])(61\.5|171)(?![\w-])/;
    expect('"any": 61.5,\n"other": 171\n').toMatch(weight);
    expect(text).not.toMatch(weight);
    expect(file.tables.people).toHaveLength(2);
    expect(file.tables.ratings).toHaveLength(1);
  });

  it('leave out what the swaps of a pot were worked out from', async () => {
    const sync = open();
    expect(
      sync
        .snapshot()
        .plans.flatMap((p) => p.batches)
        .some((b) => b.swapsFor),
    ).toBe(true);
    const { text } = await read(await sync.exportAll());
    expect(text).toContain('"swaps"');
    expect(text).not.toContain('swapsFor');
  });

  it('put only one’s own rows into the weight file', async () => {
    const theirs: SampleRow = {
      table: 'weight_entries',
      patch: { personId: ids.personB, date: '2027-01-04', kg: 72.5 },
    };
    const { text } = await read(await open({ rows: [...sampleRows(), theirs] }).exportOwn());
    const file = JSON.parse(text) as { kind: string; tables: Record<string, { personId: string }[]> };
    expect(file.kind).toBe('cave_shopping/weight');
    expect(Object.keys(file.tables).sort()).toEqual(
      ['ratings', 'target_notes', 'weight_entries', 'weight_goals', 'weight_prefs'].sort(),
    );
    for (const rows of Object.values(file.tables)) {
      expect(rows.map((r) => r.personId)).toEqual(rows.map(() => ids.personA));
    }
    expect(text).not.toContain('72.5');
  });

  it('are blocked by the privacy check, renamed too', async () => {
    // Imported by a computed name: the app's types know nothing of Node.
    const [path, node] = ['../../tools/privacy/rules.mjs', 'node:buffer'];
    const rules = await import(/* @vite-ignore */ path!);
    const { Buffer } = await import(/* @vite-ignore */ node!);
    const blocked = (name: string, text: string) =>
      rules
        .scanFile({ path: name, content: Buffer.from(text) })
        .findings.map((f: { rule: string }) => f.rule);
    const sync = open();
    for (const file of [await sync.exportAll(), await sync.exportOwn()]) {
      expect(blocked(file.name, await file.text())).toContain('file-type');
      expect(blocked('notes.json', await file.text())).toContain('file-type');
    }
    expect(blocked('notes.json', '{ "kind": "something else" }')).toEqual([]);
  });
});

describe('without a server', () => {
  const accounts = [
    { name: 'person-a', personId: ids.personA },
    { name: 'person-b', personId: null },
  ];
  // Assembled here: no password stands in a file.
  const word = ['any', 'word'].join(' ');

  it('signs in the accounts of the sample and lets each person be claimed once', async () => {
    const sync = open({ me: null, signedIn: false, accounts });
    expect(sync.state().account).toBe('out');
    expect(sync.snapshot().people).toEqual([]);
    expect(await sync.signIn('nobody', word)).toBe('wrong');
    expect(await sync.signIn('person-b', '')).toBe('wrong');
    expect(await sync.signIn('person-b', word)).toBe('ok');
    expect(await sync.claimPerson(ids.personA)).toBe(false);
    expect(await sync.claimPerson('nobody')).toBe(false);
    expect(await sync.claimPerson(ids.personB)).toBe(true);
    expect(sync.snapshot().me).toBe(ids.personB);
    expect(await sync.claimPerson(ids.personB)).toBe(false);
    await sync.signOut({ discardUnsent: false });
    expect(sync.snapshot().people).toEqual([]);
    await expect(sync.edit('op', () => {})).rejects.toThrow();
  });

  it('tells listeners what arrived', () => {
    const sync = open();
    const seen: string[] = [];
    let drawn = 0;
    const stop = sync.onSynced((tables) => seen.push(...tables));
    sync.subscribe(() => drawn++);
    sync.receive([{ table: 'pots', id: ids.pot, patch: { name: 'Theirs' } }]);
    stop();
    sync.receive([{ table: 'pots', id: ids.pot, patch: { name: 'Again' } }]);
    expect(seen).toEqual(['pots']);
    expect(drawn).toBe(2);
  });

  it('shares, deletes everything and looks nothing up unless allowed', async () => {
    const sync = open({ rows: sampleRows().filter((r) => r.table !== 'person_shares') });
    expect(sync.snapshot().shares).toEqual([]);
    expect(await sync.setShare(true)).toBe(true);
    expect(sync.snapshot().shares).toEqual([{ personId: ids.personA, shared: true }]);
    await sync.keepWeightHere(false);
    expect(sync.snapshot().weight).toEqual([]);
    expect(await sync.lookupBarcode('1')).toEqual({ status: 'missing' });
    expect(await sync.deleteAll('')).toBe('wrong');
    expect(await sync.deleteAll(word)).toBe('ok');
    expect(sync.snapshot().pots).toEqual([]);
    expect(sync.snapshot().me).toBeNull();
    expect(await sync.lookupBarcode('1')).toEqual({ status: 'off' });
    expect(await sync.setShare(true)).toBe(false);
  });
});

describe('what the records of a cooking say of a pot', () => {
  const cooking = {
    ...{ recipe: 'lentil-stew', date: '2027-01-04', scale: 1, swaps: null, swapsFor: null, ordinary: null },
    ...{ meals: {}, without: {}, guests: {} },
  };
  const record = (op: string, cooked: object | null): SampleRow => ({
    table: 'cook_logs',
    patch: { batchId: ids.batch, group: `by|${op}|`, cookedOn: '2027-01-04', cooking: cooked },
  });
  const pot = (...records: SampleRow[]) =>
    open({ rows: [...sampleRows(), ...records] })
      .snapshot()
      .plans[0]!.batches.find((batch) => batch.id === ids.batch)!;

  it('goes along with the pot, each record as it is, also one that says nothing', () => {
    const full = { ...cooking, swaps: { yoghurt: 'yoghurt-lactose-free' }, ordinary: ['cream'] };
    const shown = pot(record('one', full), record('two', cooking), record('three', null));
    expect(shown.records!.said).toHaveLength(3);
    expect(shown.records!.said).toEqual(
      expect.arrayContaining([
        { recipeId: 'lentil-stew', swaps: { yoghurt: 'yoghurt-lactose-free' }, ordinary: ['cream'] },
        { recipeId: 'lentil-stew' },
        {},
      ]),
    );
    // The sample's pot has `cream` on its own row, and one record says it too.
    expect(shown.records!.tapped).toEqual(['cream']);
    expect(shown.ordinary).toEqual(['cream']);
  });

  it('says the same once, and in the same order whichever record came first', () => {
    const swaps = { rice: 'bulgur', yoghurt: 'yoghurt-lactose-free' };
    const one = { ...cooking, swaps };
    const again = { ...cooking, swaps: { yoghurt: 'yoghurt-lactose-free', rice: 'bulgur' } };
    const shown = pot(record('one', one), record('two', again), record('three', cooking));
    expect(shown.records!.said).toHaveLength(2);
    const other = pot(record('three', cooking), record('two', again), record('one', one));
    expect(other.records).toEqual(shown.records);
  });

  it('says nothing of a pot whose cookings were all taken back', () => {
    const taken = { ...record('one', cooking), id: 'record' };
    const rows = open({ rows: [...sampleRows(), taken] });
    rows.receive([{ table: 'cook_logs', id: 'record', patch: { deleted: true } }]);
    expect(
      rows.snapshot().plans[0]!.batches.find((batch) => batch.id === ids.batch)!.records,
    ).toBeUndefined();
  });
});
