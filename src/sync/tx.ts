// One edit: the changes a screen makes, collected and stamped, so that the store
// takes all of them or none. Used by the real engine and by openMemorySync.
import type { CookLog, DateStr, Id, WeekPlan, Write } from '../domain/types.ts';
import { idColumns, randomId, rowId } from './ids.ts';
import { isNotCooked, isOwnCooking, potsView, type SyncData } from './map.ts';
import { mealKey } from '../logic/nutrition.ts';
import type { StoredRow } from './merge.ts';
import {
  followStamp,
  isFollowOf,
  makeStamp,
  parseStamp,
  rankOf,
  zeroStamp,
  type Clock,
  type Rank,
} from './stamp.ts';
import { columnsOf, defOf, groupsOf, isTableName, type Rows, type TableName } from './tables.ts';

export interface Tx {
  /** `idOrFixed`: the id of a row, or the columns that name a new one. */
  put<T extends TableName>(
    table: T,
    idOrFixed: Id | Partial<Rows[T]>,
    patch: Partial<Rows[T]> & { deleted?: boolean },
  ): Id;
  remove(table: TableName, id: Id): void;
  /**
   * A value the app works out from other rows, such as the products of a pot, in a row that is
   * there. Its group gets the smallest stamp above the one it has (`followStamp`), and the row is
   * not marked as there: whatever a person changes meanwhile, here or on the other phone, wins
   * over it, and the step that wrote the value before can still be undone.
   */
  follow<T extends TableName>(table: T, id: Id, patch: Partial<Rows[T]>): void;
  /** The weeks and people as this edit has left them so far. */
  view(): Pick<SyncData, 'plans' | 'planInfo' | 'people'>;
  /** Changes the app makes by itself: they never beat a person's. */
  auto(fn: (tx: Tx) => void): void;
  saveWeek(plan: WeekPlan, chains: string[]): void;
  choosePlan(planId: Id): void;
  finishShopping(items: { id: Id; chain: string | null; trip: number }[], on: DateStr, writes: Write[]): void;
  /** Undo of a step that cooks is never refused: what somebody changed since stays. */
  cookBatch(batchId: Id, logs: CookLog[], writes: Write[]): void;
  /** Takes back every cooking of the pot that this phone sees, whoever made it. */
  uncook(batchId: Id): void;
  /** Takes back what was said of meals as not eaten because this pot was not cooked. */
  forgetNotCooked(batchId: Id): void;
  undoMoves(writes: Write[]): void;
}

/** A row the edit changed. */
export interface Change {
  table: TableName;
  id: Id;
  before: StoredRow | undefined;
  after: StoredRow;
  /** The groups that got a new stamp. */
  groups: string[];
  /** Those of them that only `auto` wrote. */
  auto: string[];
  /** Those of them that only `follow` wrote: Undo leaves them where the row has changed since. */
  derived?: string[];
}

export interface RowReader {
  read(table: TableName, id: Id): StoredRow | undefined;
  rows(table: TableName): Iterable<StoredRow>;
}

// NUL and halves of a character, which the database refuses.
const BROKEN = /\0|\p{Surrogate}/gu;

/** The value without NUL and half characters in any text. */
export function clean(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(BROKEN, '');
  if (Array.isArray(value)) return value.map(clean);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k.replace(BROKEN, ''), clean(v)]));
}

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || a === undefined) return b === null || b === undefined;
  if (typeof a !== 'object' || typeof b !== 'object' || b === null) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

interface Options {
  rank?: Rank;
  /** New stamps even where nothing changes: a choice made again, "cooked". */
  force?: boolean;
}

/** The columns of `now` that are not as in `was`. */
const changed = <T extends object>(now: T, was: object): Partial<T> =>
  Object.fromEntries(
    Object.entries(now).filter(([column, value]) => !same(value, (was as Record<string, unknown>)[column])),
  ) as Partial<T>;

export function runEdit(store: RowReader, clock: Clock, fn: (tx: Tx) => void): Change[] {
  const changes = new Map<string, Change>();
  let automatic = false;
  let following = false;
  let cooking = false;
  let time: number | null = null;
  // One time for the whole edit.
  const now = () => (time ??= clock.tick());

  const key = (table: string, id: Id) => `${table}/${id}`;
  const current = (table: TableName, id: Id) => changes.get(key(table, id))?.after ?? store.read(table, id);
  const all = (table: TableName): StoredRow[] => {
    const rows = new Map([...store.rows(table)].map((row) => [row.id, row]));
    for (const change of changes.values()) if (change.table === table) rows.set(change.id, change.after);
    return [...rows.values()];
  };

  function record(table: TableName, id: Id, after: StoredRow, groups: string[]) {
    const old = changes.get(key(table, id));
    const auto = old?.auto ?? [];
    const fresh = groups.filter((group) => !old?.groups.includes(group));
    const derived = following
      ? [...(old?.derived ?? []), ...fresh]
      : (old?.derived ?? []).filter((group) => !groups.includes(group));
    changes.set(key(table, id), {
      table,
      id,
      before: old ? old.before : store.read(table, id),
      after,
      groups: [...new Set([...(old?.groups ?? []), ...groups])],
      // What a person wrote in this step stays a person's.
      auto: automatic ? [...auto, ...fresh] : auto.filter((group) => !groups.includes(group)),
      ...(derived.length > 0 && { derived }),
    });
  }

  /** Gives the groups new stamps, where the new one is not beaten by the old. */
  function stampRow(
    table: TableName,
    id: Id,
    old: StoredRow | undefined,
    values: Record<string, unknown>,
    groups: string[],
    rank: Rank,
    lowest = false,
  ) {
    const row: StoredRow = old ? { ...old, stamps: { ...old.stamps } } : { id, deleted: false, stamps: {} };
    if (!old) {
      for (const column of columnsOf(table)) row[column] = values[column] ?? null;
    }
    const stamped: string[] = [];
    for (const group of groups) {
      const before = row.stamps[group];
      const own = automatic ? 0 : (Math.max(rank, rankOf(before)) as Rank);
      let stamp = lowest ? zeroStamp(clock.device) : makeStamp(own, now(), clock.device);
      if (following) stamp = followStamp(before, clock.device);
      else if (before !== undefined && stamp <= before) {
        // An automatic write over a person's.
        if (own < rankOf(before)) continue;
        // Written earlier in this edit, or the stored time is ahead of this
        // phone's: a change must not vanish for that.
        stamp = changes.get(key(table, id))?.groups.includes(group) ? before : after(before, own);
      }
      row.stamps[group] = stamp;
      stamped.push(group);
      for (const column of groupsOf(table)[group]!) {
        if (column === 'deleted') row.deleted = values.deleted === true;
        else if (column in values) row[column] = values[column] ?? null;
      }
    }
    if (stamped.length > 0) record(table, id, row, stamped);
  }

  /** A stamp that beats `before`. */
  function after(before: string, rank: Rank): string {
    const stamp = makeStamp(rank, parseStamp(before)!.ms + 1, clock.device);
    clock.see({ stamp });
    return stamp;
  }

  function write(
    table: TableName,
    idOrFixed: Id | object,
    patch: object,
    { rank = 1, force = false }: Options = {},
  ): Id {
    if (!isTableName(table)) throw new Error(`unknown table ${String(table)}`);
    const def = defOf(table);
    if (def.writer === 'server') throw new Error(`${table} is written by the server only`);
    const fixed = typeof idOrFixed === 'string' ? {} : idOrFixed;
    const values = clean({ ...fixed, ...patch }) as Record<string, unknown>;
    delete values.id;
    const known = columnsOf(table);
    for (const column of Object.keys(values)) {
      if (values[column] === undefined) delete values[column];
      else if (column !== 'deleted' && !known.includes(column)) {
        throw new Error(`${table} has no column ${column}`);
      }
    }
    const id =
      typeof idOrFixed === 'string'
        ? idOrFixed
        : idColumns(table, values)
          ? rowId(table, values)
          : randomId();
    const old = current(table, id);
    const creating = def.createdLowest === true && def.fixed.every((column) => column in values);

    if (!old) {
      const groups = Object.entries(def.groups)
        .filter(([, columns]) => columns.some((column) => column in values))
        .map(([group]) => group);
      stampRow(table, id, undefined, values, [...groups, 'life'], rank, creating);
      return id;
    }
    // Creating a lot again changes nothing; one that was removed comes back.
    if (creating) {
      if (old.deleted && !automatic) stampRow(table, id, old, {}, ['life'], rank);
      return id;
    }
    for (const column of def.fixed) {
      if (column in values && !same(values[column], old[column])) {
        throw new Error(`${table}.${column} cannot change`);
      }
    }
    const groups = Object.entries(def.groups)
      .filter(([, columns]) => {
        const given = columns.filter((column) => column in values);
        return given.length > 0 && (force || given.some((column) => !same(values[column], old[column])));
      })
      .map(([group]) => group);
    const removing = values.deleted === true;
    const reviving = old.deleted && !removing;
    // Every edit of a person also marks the row as there, so a later edit beats a
    // removal. The app's own changes never decide that.
    const life = !automatic && !following && (groups.length > 0 || reviving || (removing && !old.deleted));
    if (life) groups.push('life');
    stampRow(table, id, old, values, groups, rank);
    return id;
  }

  function remove(table: TableName, id: Id) {
    const old = current(table, id);
    if (!old) return;
    if (automatic) {
      if (table !== 'list_items') throw new Error('Only the list is changed by the app itself');
      write(table, id, { dropped: true });
      return;
    }
    if (table === 'list_items' && old.source === 'plan') {
      throw new Error('A row from a plan is not removed by hand');
    }
    if (old.deleted) return;
    const def = defOf(table);
    if (!def.erase) {
      stampRow(table, id, old, { deleted: true }, ['life'], 1);
      return;
    }
    const empty: Record<string, unknown> = { deleted: true };
    for (const column of Object.values(def.groups).flat()) empty[column] = null;
    stampRow(table, id, old, empty, [...Object.keys(def.groups), 'life'], 1);
  }

  const apply = (writes: Write[]) => {
    for (const w of writes) write(w.table as TableName, w.id, w.patch);
  };
  const must = (table: TableName, id: Id) => {
    const row = current(table, id);
    if (!row) throw new Error(`no such row in ${table}`);
    return row;
  };

  function choosePlan(planId: Id) {
    const plan = must('week_plans', planId);
    for (const other of all('week_plans')) {
      if (other.deleted || other.weekStart !== plan.weekStart) continue;
      write('week_plans', other.id, { chosen: other.id === planId }, { force: true });
    }
  }

  const tx: Tx = {
    put: (table, idOrFixed, patch) => write(table, idOrFixed, patch),
    remove,
    view: () => potsView(all),
    follow(table, id, patch) {
      const row = current(table, id);
      if (!row || row.deleted) return;
      following = true;
      try {
        write(table, id, patch);
      } finally {
        following = false;
      }
    },
    auto(run) {
      const before = automatic;
      automatic = true;
      try {
        run(tx);
      } finally {
        automatic = before;
      }
    },
    saveWeek(plan, chains) {
      const old = current('week_plans', plan.id);
      // What is saved back as it is shown stays as it was entered: a cooked pot is shown from its
      // record, with no more handed out than it holds, and meals of a pot "not quite" as skipped.
      const shown = potsView(all).plans.find((p) => p.id === plan.id);
      const were = new Map((shown?.meals ?? []).map((meal) => [mealKey(meal), meal]));
      write('week_plans', plan.id, { weekStart: plan.weekStart, shoppingDay: plan.shoppingDay, chains });
      const kept = new Set<Id>();
      for (const batch of plan.batches) {
        const { id, recipeId, scale, cookDate } = batch;
        // "As in the recipe" is stored as null, whichever way it was said.
        const swaps = batch.swaps && Object.keys(batch.swaps).length > 0 ? batch.swaps : null;
        const was = shown?.batches.find((one) => one.id === id);
        const patch = { planId: plan.id, recipeId, scale, cookDate, swaps };
        kept.add(
          write('batches', id, was ? changed(patch, { ...was, planId: plan.id, swaps: was.swaps }) : patch),
        );
      }
      for (const meal of plan.meals) {
        const { personId, date, slot } = meal;
        const choice = (one: typeof meal) => ({
          kind: one.kind,
          batchId: one.batchId ?? null,
          share: one.share ?? null,
          without: one.without ?? null,
          kcalAssumed: one.kcalAssumed ?? null,
        });
        const was = were.get(mealKey(meal));
        const now = choice(meal);
        // Of another kind or pot it is a new choice, all of which is stored.
        const patch: Partial<Rows['meals']> =
          was && was.kind === meal.kind && was.batchId === meal.batchId ? changed(now, choice(was)) : now;
        // The solver's sum can miss 1 by the last bit, and the server takes 0 to 1 only.
        if (typeof patch.share === 'number') patch.share = Math.min(1, Math.max(0, patch.share));
        kept.add(write('meals', { planId: plan.id, personId, date, slot }, patch));
      }
      for (const guest of plan.guests) {
        const { date, slot, batchId, servings } = guest;
        const was = shown?.guests.find((g) => g.date === date && g.slot === slot && g.batchId === batchId);
        const patch = was?.servings === servings ? {} : { servings };
        kept.add(write('guest_meals', { planId: plan.id, date, slot, batchId }, patch));
      }
      // Guests and meals before the batches they eat from.
      for (const table of ['guest_meals', 'meals', 'batches'] as const) {
        for (const row of all(table)) if (row.planId === plan.id && !kept.has(row.id)) remove(table, row.id);
      }
      if (!old || old.deleted) choosePlan(plan.id);
    },
    choosePlan,
    finishShopping(items, on, writes) {
      for (const { id, chain, trip } of items) {
        must('list_items', id);
        // No shop set up yet: whatever the other phone knows stays.
        write('list_items', id, { finished: { trip, on }, ...(chain === null ? {} : { chain }) });
      }
      apply(writes);
    },
    cookBatch(batchId, logs, writes) {
      must('batches', batchId);
      const cookedOn = logs[0]?.cookedOn;
      if (!cookedOn) throw new Error('Cooking needs the day');
      write('batches', batchId, { cookedOn }, { rank: 2, force: true });
      for (const log of logs) {
        // A shared row is there for a weight. Without one it would take away what the other phone
        // weighed.
        if (log.netGrams === null) continue;
        write(
          'cook_logs',
          { batchId, group: log.group },
          { cookedOn: log.cookedOn, netG: log.netGrams, potId: log.potId },
        );
      }
      apply(writes);
      cooking = true;
    },
    uncook(batchId) {
      for (const row of all('cook_logs')) if (row.batchId === batchId) remove('cook_logs', row.id);
      for (const row of all('stock_moves')) {
        if (row.kind === 'use' && row.ref === batchId) remove('stock_moves', row.id);
      }
      if (must('batches', batchId).cookedOn) write('batches', batchId, { cookedOn: null });
    },
    forgetNotCooked(batchId) {
      // Stamped as worked out from the row: after this step is taken back, who said "Not quite"
      // still finds the row as they left it and can take it back too.
      following = true;
      try {
        for (const row of all('cook_logs')) {
          if (row.batchId === batchId && isNotCooked(row.group)) remove('cook_logs', row.id);
        }
      } finally {
        following = false;
      }
    },
    undoMoves: apply,
  };
  fn(tx);
  const made = [...changes.values()];
  // As worked out: Undo puts back what is as the step left it, and leaves the rest.
  return cooking ? made.map((change) => ({ ...change, derived: change.groups })) : made;
}

/**
 * The changes that take an edit back, or null if somebody changed one of its
 * groups since.
 */
export function undoChanges(
  edit: Change[],
  store: RowReader,
  clock: Clock,
  then?: (tx: Tx) => void,
): Change[] | null {
  let time: number | null = null;
  const out: Change[] = [];
  // Pots of which somebody has taken the step's cooking back already, as "Not cooked after all" does.
  const takenBack = new Set(
    edit.flatMap(({ table, id, before, after }) =>
      !before && table === 'cook_logs' && isOwnCooking(after.group) && store.read(table, id)?.deleted
        ? [after.batchId]
        : [],
    ),
  );
  for (const { table, id, before, after, groups, auto, derived = [] } of edit) {
    const def = defOf(table);
    const saidNotCooked = table === 'cook_logs' && isNotCooked(after.group);
    // What such a step took away of a "Not quite" was forgotten with its cooking, and stays so.
    if (saidNotCooked && before && after.deleted && takenBack.has(after.batchId)) continue;
    // A lot stays: the other phone may use it. Its movements are taken back.
    if (!before && def.keepOnUndo) continue;
    const now = store.read(table, id);
    if (!now) return null;
    // A calculated list row is not removed: the next calculation could not bring
    // it back. It is dropped, as the app itself does it.
    const drop = !before && table === 'list_items' && after.source === 'plan';
    // "Not quite" taken back by who said it is that person's word, whatever else the step did. As
    // something worked out it would pass for nothing, and the Undo of a "Yes" would give it back.
    const withdrawn = !before && saidNotCooked;
    const touched = groups.filter((group) => group !== 'life');
    // Taking a new row away takes all of it, also what was filled in since. The
    // app's own later figures on a calculated row are no reason to keep it.
    // What the app worked out from the step's own values is no change of anybody's.
    const since = (group: string) =>
      now.stamps[group] !== after.stamps[group] && !isFollowOf(now.stamps[group], after.stamps[group]);
    const changed = before
      ? touched.filter(since)
      : Object.keys(now.stamps).filter((group) => since(group) && (!drop || rankOf(now.stamps[group]) > 0));
    // What only the app worked out is no reason to refuse: it stays as it is now.
    if (changed.some((group) => !derived.includes(group))) return null;
    // A later edit of another group also restamps `life`: only its value counts.
    if (groups.includes('life') && !derived.includes('life') && now.deleted !== after.deleted) return null;

    const row: StoredRow = { ...now, stamps: { ...now.stamps } };
    let stamped: string[];
    let automatic = auto;
    if (drop) {
      row.dropped = true;
      // Ticked in the same step: that is taken back too.
      const ticked = touched.filter((group) => !auto.includes(group));
      for (const group of ticked) {
        for (const column of groupsOf(table)[group]!) row[column] = null;
      }
      stamped = [...new Set([...ticked, 'what'])];
      automatic = auto.includes('what') ? auto : [...auto, 'what'];
    } else {
      const restore = (before ? touched : def.erase ? Object.keys(def.groups) : []).filter(
        (group) => !changed.includes(group),
      );
      for (const group of restore) {
        for (const column of groupsOf(table)[group]!) row[column] = before?.[column] ?? null;
      }
      const ownStep = !withdrawn && groups.every((group) => auto.includes(group) || derived.includes(group));
      // A cooking step can remove a row ("Not quite", answered with "Yes") or bring one back. That
      // is taken back too, unless somebody removed or wrote the row since.
      const moved = before && before.deleted !== after.deleted && now.deleted === after.deleted;
      // Apart from that, the app's changes of a row that was there never touch `life`, neither
      // does taking them back: what was removed since stays removed.
      if (before && ownStep && !(moved && !since('life'))) {
        stamped = restore;
      } else {
        row.deleted = before ? before.deleted : true;
        stamped = [...restore, 'life'];
        // `life` is the app's only if all of the step was.
        if (ownStep) automatic = [...auto, 'life'];
      }
    }
    if (stamped.length === 0) continue;
    time ??= clock.tick();
    for (const group of stamped) {
      const current = now.stamps[group];
      // Worked out, and so put back as worked out: a change that is on its way still wins.
      if (derived.includes(group) && !withdrawn) {
        row.stamps[group] = followStamp(current, clock.device);
        continue;
      }
      const rank = automatic.includes(group) ? 0 : (Math.max(1, rankOf(current)) as Rank);
      let stamp = makeStamp(rank, time, clock.device);
      // The app's own values go back below what a person wrote, so the rank may
      // fall; the time still has to be later.
      if (current !== undefined && rankOf(current) === rank && stamp <= current) {
        stamp = makeStamp(rank, parseStamp(current)!.ms + 1, clock.device);
        clock.see({ stamp });
      }
      row.stamps[group] = stamp;
    }
    out.push({ table, id, before: now, after: row, groups: stamped, auto: automatic });
  }
  return then ? andThen(out, store, clock, then) : out;
}

/** What `then` writes over the rows as `undone` leaves them, with each row named once. */
function andThen(undone: Change[], store: RowReader, clock: Clock, then: (tx: Tx) => void): Change[] {
  const key = (table: string, id: Id) => `${table}/${id}`;
  const changes = new Map(undone.map((change) => [key(change.table, change.id), change]));
  const left: RowReader = {
    read: (table, id) => changes.get(key(table, id))?.after ?? store.read(table, id),
    rows: (table) => {
      const rows = new Map([...store.rows(table)].map((row) => [row.id, row]));
      for (const change of undone) if (change.table === table) rows.set(change.id, change.after);
      return rows.values();
    },
  };
  for (const change of runEdit(left, clock, then)) {
    const first = changes.get(key(change.table, change.id));
    const groups = [...new Set([...(first?.groups ?? []), ...change.groups])];
    changes.set(key(change.table, change.id), { ...change, before: first?.before ?? change.before, groups });
  }
  return [...changes.values()];
}
