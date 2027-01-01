// What a `Change` does to the store of WP5: the port runs it on whatever `Sync` it is given.
import type { Batch, DateStr, Id, Label, Meal, WeekPlan, Write } from '../domain/types.ts';
import {
  cookingOf,
  notCooked,
  ownCooking,
  rowId,
  type Sync,
  type TableName,
  type Tx,
} from '../sync/index.ts';
import type { SyncData } from './contract.ts';
import type { Catalogue } from './real/afterChange.ts';
import { toWrites } from './model/inventory.ts';
import { swapsPrint } from './model/logic.ts';
import { asBought, potWrites, type Pots, type PotWrite } from './model/potSwaps.ts';
import { mealKey } from './model/logic.ts';
import { getListWriter, newId, UndoRefused, type Change, type Snapshot } from './port.ts';

/** `tx.put` for a table known only at run time; the store checks table and columns. */
const put = (tx: Tx, table: string, id: Id | object, patch: object) =>
  (tx.put as (t: TableName, i: unknown, p: unknown) => Id)(table as TableName, id, patch);

const apply = (tx: Tx, writes: Write[]) => {
  for (const w of writes) put(tx, w.table, w.id, w.patch);
};

/** Only what the patch names, under the column names of the tables. */
const columns = (patch: object, names: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(patch)
      .filter(([key]) => key in names)
      .map(([key, value]) => [names[key]!, value]),
  );

const same = (names: string) => Object.fromEntries(names.split(' ').map((n) => [n, n]));

function exclusion(tx: Tx, personId: Id, kind: 'label' | 'recipe', ref: string, on: boolean) {
  const fixed = { personId, kind, ref: ref as Label };
  if (on) tx.put('exclusions', fixed, { deleted: false });
  else tx.remove('exclusions', rowId('exclusions', fixed));
}

/** "No milk at all" is no exclusion row but the answer about milk (lactose-free.md). */
function setLabel(tx: Tx, data: SyncData, personId: Id, label: Label, on: boolean) {
  if (label !== 'lactose') return exclusion(tx, personId, 'label', label, on);
  const old = data.people.find((p) => p.id === personId);
  if (on !== !!old?.excludedLabels.includes('lactose')) {
    tx.put('people', personId, { milk: on ? 'none' : null, milkFine: null });
  }
}

/**
 * The one stored answer about milk, from the label and from `lactoseFree`: written only where one
 * of the two is changed, so that saving something else leaves it as it is.
 */
function saveMilk(tx: Tx, data: SyncData, { id, patch }: Extract<Change, { kind: 'savePerson' }>) {
  const old = data.people.find((p) => p.id === id);
  const had = !!old?.excludedLabels.includes('lactose');
  const none = patch.excludedLabels ? patch.excludedLabels.includes('lactose') : had && !patch.lactoseFree;
  const free = 'lactoseFree' in patch;
  if (none) {
    if (!had) tx.put('people', id, { milk: 'none', milkFine: null });
  } else if (patch.lactoseFree) {
    tx.put('people', id, { milk: 'lactoseFree', milkFine: patch.lactoseFree.fine });
  } else if (free && old?.lactoseFree) {
    tx.put('people', id, { milk: 'all', milkFine: null });
  } else if (had) {
    tx.put('people', id, { milk: null, milkFine: null });
  }
}

function savePerson(tx: Tx, data: SyncData, change: Extract<Change, { kind: 'savePerson' }>) {
  const { id, patch } = change;
  const own = columns(patch, same('dailyKcal proteinMinG bufferKcal slotShares'));
  if (Object.keys(own).length) put(tx, 'people', id, own);
  saveMilk(tx, data, change);
  const old = data.people.find((p) => p.id === id);
  for (const [key, kind] of [
    ['excludedLabels', 'label'],
    ['excludedRecipes', 'recipe'],
  ] as const) {
    const next = patch[key] as string[] | undefined;
    if (!next) continue;
    for (const ref of new Set([...(old?.[key] ?? []), ...next]))
      if (kind !== 'label' || ref !== 'lactose') exclusion(tx, id, kind, ref, next.includes(ref));
  }
  if (patch.avoids) {
    setAvoid(
      tx,
      id,
      patch.avoids,
      (old?.avoids ?? []).map((a) => a.what),
      data,
    );
  }
  if (patch.usual) {
    for (const slot of ['breakfast', 'lunch', 'snack'] as const) {
      const usual = patch.usual[slot];
      if (usual) tx.put('usual_meals', { personId: id, slot }, { ...usual, deleted: false });
      else tx.remove('usual_meals', rowId('usual_meals', { personId: id, slot }));
    }
  }
}

function setAvoid(
  tx: Tx,
  personId: Id,
  set: SyncData['people'][number]['avoids'],
  clear: SyncData['people'][number]['avoids'][number]['what'][],
  data: SyncData,
) {
  const row = (what: (typeof clear)[number]) =>
    'family' in what
      ? { personId, kind: 'family' as const, ref: what.family }
      : { personId, kind: 'ingredient' as const, ref: what.ingredientId };
  const kept = new Set(set.map((a) => JSON.stringify(row(a.what))));
  const gone = new Set(clear.map((what) => JSON.stringify(row(what))));
  for (const a of data.people.find((p) => p.id === personId)?.avoids ?? []) {
    const key = JSON.stringify(row(a.what));
    if (gone.has(key) && !kept.has(key)) tx.remove('avoids', rowId('avoids', row(a.what)));
  }
  for (const a of set) tx.put('avoids', row(a.what), { when: a.when, deleted: false });
}

function savePlan(tx: Tx, data: SyncData, plan: WeekPlan, chains: string[] | undefined) {
  tx.saveWeek(plan, chains ?? data.planInfo.get(plan.id)?.chains ?? []);
}

/** A pot with the meals eaten from it, in other amounts than stored. */
export interface ShownPot {
  planId: Id;
  batch: Batch;
  meals: Meal[];
}

/**
 * The amounts of a pot and nothing else: a whole week saved here would take back what the other
 * phone did to it meanwhile. Nothing is written if the pot has another dish by now, or is cooked.
 */
function savePot(tx: Tx, data: SyncData, { planId, batch, meals }: ShownPot) {
  const plan = data.plans.find((p) => p.id === planId);
  const now = plan?.batches.find((b) => b.id === batch.id);
  if (!plan || !now || now.cooked || now.recipeId !== batch.recipeId) return;
  tx.put('batches', batch.id, { scale: batch.scale });
  for (const { personId, date, slot, share, without } of meals) {
    const eats = plan.meals.some(
      (m) => m.personId === personId && m.date === date && m.slot === slot && m.batchId === batch.id,
    );
    if (!eats) continue;
    const patch = { share: share ?? null, without: without ?? null };
    tx.put('meals', { planId, personId, date, slot }, patch);
  }
}

function edit(
  tx: Tx,
  data: SyncData,
  change: Exclude<Change, { kind: 'undo' }>,
  today: DateStr,
  catalogue: Catalogue,
  shown: ShownPot[],
) {
  switch (change.kind) {
    case 'savePerson':
      return savePerson(tx, data, change);
    case 'saveProfile':
      put(tx, 'people', change.id, columns(change.patch, same('displayName language rulesAnswered')));
      return;
    case 'savePot':
      put(tx, 'pots', change.id, columns(change.patch, { name: 'name', emptyGrams: 'emptyG' }));
      return;
    case 'deletePot':
      return tx.remove('pots', change.id);
    case 'saveSettings':
      for (const [key, value] of Object.entries(change.patch)) {
        if (key !== 'timeLimits') tx.put('settings', { key }, { value });
      }
      if (change.patch.timeLimits) {
        for (let day = 1; day <= 7; day++) {
          const value = change.patch.timeLimits[day as 1] ?? null;
          tx.put('settings', { key: `timeLimit:${day}` }, { value });
        }
      }
      return;
    case 'savePlan':
      savePlan(tx, data, change.plan, change.chains);
      return apply(tx, change.puts ?? []);
    case 'choosePlan':
      return tx.choosePlan(change.planId);
    case 'setAvoid':
      if (change.label) setLabel(tx, data, change.personId, change.label, true);
      return setAvoid(tx, change.personId, change.set, change.clear, data);
    case 'setLabel':
      return setLabel(tx, data, change.personId, change.label, change.on);
    case 'checkItem': {
      // The day it is first ticked is the day it was bought: an amount changed later keeps it.
      const was = data.list.find((i) => i.id === change.itemId)?.checkedPacks?.[0]?.on;
      const checkedPacks = change.packs?.map((pack) => ({ ...pack, on: was ?? today })) ?? null;
      tx.put('list_items', change.itemId, { checked: checkedPacks !== null, checkedPacks });
      return;
    }
    case 'saveItems':
      for (const id of change.remove) tx.remove('list_items', id);
      for (const item of change.add) {
        const { id, weekPlanId, neededGrams, source, list, part, ...rest } = item;
        const fixed = { planId: weekPlanId, source, list, part };
        tx.put('list_items', id, { ...fixed, ...rest, neededG: neededGrams, dropped: false });
      }
      return;
    case 'addToTrip': {
      const row = data.list.find((i) => i.id === change.itemId);
      if (!row) throw new Error('No such row');
      const planId = row.weekPlanId;
      const already = data.list.some(
        (i) =>
          i.list === 'week' &&
          i.source === 'manual' &&
          i.weekPlanId === planId &&
          i.ingredientId === row.ingredientId &&
          !i.finished,
      );
      if (already) return;
      const { ingredientId, packs, neededGrams: neededG, chain } = row;
      tx.put('list_items', change.opId, {
        planId,
        source: 'manual',
        list: 'week',
        part: 1,
        ingredientId,
        text: row.text,
        packs,
        neededG,
        chain,
        dropped: false,
        checked: false,
      });
      return;
    }
    case 'finishShopping': {
      // Once per row: the other phone's "Done shopping" may have come first.
      const done = new Set(data.list.flatMap((i) => (i.finished ? [i.id] : [])));
      // trip = 1 + the highest finished trip of this plan and chain.
      const items = change.items
        .filter(({ id }) => !done.has(id))
        .map(({ id, chain }) => {
          const row = data.list.find((i) => i.id === id);
          const trips = data.list
            .filter((i) => i.weekPlanId === row?.weekPlanId && i.chain === (chain ?? row?.chain ?? null))
            .map((i) => i.finished?.trip ?? 0);
          return { id, chain, trip: Math.max(0, ...trips) + 1 };
        });
      const actions = change.actions.filter((a) => !(a.do === 'enter' && a.ref && done.has(a.ref)));
      const writes = toWrites(actions, data.lots, data.moves, new Map(), change.opId, change.on);
      if ('refused' in writes) throw new Error(writes.refused);
      return tx.finishShopping(items, change.on, writes);
    }
    case 'cookBatch': {
      for (const pot of shown) savePot(tx, data, pot);
      const plans = data.plans;
      const done = new Set(plans.flatMap((p) => p.batches).flatMap((b) => (b.cooked ? [b.id] : [])));
      // "Not quite": said of the pots, not of the meals, which are stored as they were.
      const skip = new Set(change.skip?.map(({ planId, meal }) => `${planId}|${meal}`));
      for (const plan of plans) {
        for (const meal of plan.meals) {
          const key = mealKey(meal);
          if (meal.kind !== 'batch' || !meal.batchId || !skip.has(`${plan.id}|${key}`)) continue;
          const row = { batchId: meal.batchId, group: notCooked(change.opId, key) };
          tx.put('cook_logs', row, { netG: null });
        }
      }
      for (const { batchId, uses } of change.batches) {
        // Once only, also if asked twice.
        if (done.has(batchId)) continue;
        // What the pot really used, in the same step as "cooked".
        const used = change.swaps?.[batchId];
        if (used) tx.put('batches', batchId, { swaps: Object.keys(used).length > 0 ? used : null });
        const writes = toWrites(
          [{ do: 'cook', batchId, uses }],
          data.lots,
          data.moves,
          new Map(),
          change.opId,
          // The day it was cooked, not the day it was marked.
          change.logs.find((l) => l.batchId === batchId)?.cookedOn ?? today,
        );
        if ('refused' in writes) throw new Error(writes.refused);
        const logs = change.logs.filter((l) => l.batchId === batchId);
        // All that belongs to this cooking: from now on the pot is shown from its record. Who was
        // said not to have eaten of the pot has a part in it again.
        tx.forgetNotCooked(batchId);
        // The pot as the screens read it: the record names no version that was not bought.
        const pots = asBought(tx.view().plans, catalogue);
        const plan = pots.find((p) => p.batches.some((b) => b.id === batchId));
        const cooking = plan ? cookingOf(plan, batchId) : null;
        const own = logs.map(({ group, cookedOn, netGrams, potId }): Write => {
          const row = { batchId, group: ownCooking(change.opId, group) };
          const patch = { ...row, cookedOn, netG: netGrams, potId, cooking };
          return { table: 'cook_logs', id: rowId('cook_logs', row), patch };
        });
        tx.cookBatch(batchId, logs, [...writes, ...own]);
      }
      return;
    }
    case 'uncook':
      return tx.uncook(change.batchId);
    case 'rows':
      if (change.plan) savePlan(tx, data, change.plan, undefined);
      if (change.listed) tx.auto((auto) => apply(auto, change.listed!));
      return apply(tx, change.puts);
  }
}

/** Beats nothing that a person changes, also a change that is still on its way. */
function storePots(tx: Tx, writes: PotWrite[]) {
  for (const { id, ...values } of writes) {
    // Says something about the write, and is no column.
    delete values.takesBack;
    tx.follow('batches', id, values);
  }
}

/**
 * The change, with the products of the pots that it changes what they need, in the same step and
 * the same Undo (`potWrites`). `shown`: pots to store as the screen showed them, in the same step
 * as a `cookBatch`. `true`: it changed what a person said that pots are worked out from.
 */
export async function applyChange(
  sync: Sync,
  change: Change,
  today: DateStr,
  catalogue: Catalogue,
  shown: ShownPot[] = [],
): Promise<boolean> {
  // As it was before: what this change writes anew is sent, and worked out from after the change.
  const refused = sync.refused();
  const had = answers(sync.snapshot());
  let answered = false;
  if (change.kind === 'undo') {
    const reply = await sync.undo(change.of, (tx) => {
      answered = answers(tx.view()) !== had;
      storePots(tx, potWrites(tx.view(), catalogue, today, undefined, refused));
    });
    if (!reply.ok) throw new UndoRefused(reply.reason);
    return answered;
  }
  const silent = change.kind === 'rows' && change.silent;
  await sync.edit(
    change.opId,
    (tx) => {
      const before = sync.snapshot();
      edit(tx, before, change, today, catalogue, shown);
      answered = answers(tx.view()) !== answers(before);
      storePots(tx, potWrites(tx.view(), catalogue, today, before, refused));
    },
    silent ? { silent } : undefined,
  );
  return answered;
}

/**
 * What people said that pots are worked out from: each person's answers, and for which pots the
 * ordinary product was taken.
 */
const answers = ({ people, plans }: Pick<SyncData, 'people' | 'plans'>) =>
  [
    ...people.map((person) => swapsPrint(person.id, [person])),
    ...plans
      .flatMap((plan) => plan.batches.flatMap((b) => (b.ordinary ? [`${b.id}:${b.ordinary.join()}`] : [])))
      .sort(),
  ].join();

/**
 * Works out the pots that were worked out for something else than what people entered now: after
 * a sync that joined two changes, or an older app cleared it. A write of its own and no Undo step.
 * `written`: what this port has written over another fingerprint. It writes the same over the same
 * only once: whatever made the other phone disagree, the two then rest. The port forgets them when
 * a person changes an answer here or taps about the ordinary product, which allows one more round
 * by a person's hand. `false`: it
 * threw and wrote nothing.
 */
export async function workOutPots(
  sync: Sync,
  catalogue: Catalogue,
  today: DateStr,
  written: Set<string>,
): Promise<boolean> {
  const refused = sync.refused();
  const wanted = (pots: Pots) => {
    const seen = new Map(
      pots.plans.flatMap((plan) => plan.batches.map((batch) => [batch.id, batch.swapsFor] as const)),
    );
    return potWrites(pots, catalogue, today, undefined, refused).flatMap((write) => {
      const over = seen.get(write.id);
      // A cleared one is always written: only a person's edit on an older app clears it.
      // Taking a version out of a pot that was bought as ordinary is never held back: done once, it stays.
      const isFix = write.swapsFor === undefined || write.takesBack;
      const key = over === undefined || isFix ? null : `${write.id}|${write.swapsFor}|${over}`;
      return key !== null && written.has(key) ? [] : [{ write, key }];
    });
  };
  // Without a write where there is nothing to do: each write starts a sync.
  if (sync.state().account === 'out' || wanted(sync.snapshot()).length === 0) return true;
  try {
    let made: ReturnType<typeof wanted> = [];
    const edit = (tx: Tx) => {
      made = wanted(tx.view());
      storePots(
        tx,
        made.map(({ write }) => write),
      );
    };
    await sync.edit(newId(), edit, { silent: true });
    for (const { key } of made) if (key !== null) written.add(key);
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
}

/**
 * Every port calls this after each change, an undo and what the other phone sent
 * included. It is a write of its own, as `Tx` cannot read what its own transaction
 * changed; `silent`, so that it is no undo step. One Undo still takes both back:
 * the change is undone and the list derived again (WP-6, "Undo").
 *
 * `false`: the writer threw and wrote nothing. The change is stored all the same, so
 * nothing is rejected; the port sets `listOutOfDate` until a later run succeeds.
 */
export async function writeFollowing(sync: Sync, snapshot: () => Snapshot, today: DateStr): Promise<boolean> {
  const write = getListWriter();
  if (!write || sync.state().account === 'out') return true;
  try {
    await sync.edit(newId(), (tx) => write(tx, snapshot(), today), { silent: true });
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
}
