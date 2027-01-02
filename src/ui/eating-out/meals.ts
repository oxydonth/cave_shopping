// From a tap to a stored week (WP-6, "Eating out and skipping"): `eatOut` in the planner's
// worker, its best answer saved as one step with a bar, and "Change" to another answer.
import { useEffect, useSyncExternalStore } from 'react';
import type { DateStr, Id, Slot, StockItem, WeekPlan } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { hideBar, showBar } from '../base/index.ts';
import { openPlans } from '../model/deriveList.ts';
import { askToFreeze, frozenThisWeek } from '../model/inventory.ts';
import { mealKey, stockAfterShopping, type EatOutContext, type EatOutOption } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { planEatOut } from '../planner/client.ts';
import { newId, UndoRefused, type AppPort, type Snapshot } from '../port.ts';
import { weekInput } from '../week/index.ts';
import { told, unfed } from './told.ts';

export interface Request {
  who: Id[];
  date: DateStr;
  slots: Slot[];
  as: 'eatenOut' | 'skipped';
  /** By meal key; without one a meal out counts as usual. */
  kcalAssumed: Record<string, number>;
}

/** The last meal out: what "Change" works with. */
export interface Done {
  opId: Id;
  request: Request;
  before: WeekPlan;
  /** The week as stored: once it differs, the other answers are of no use any more. */
  saved: string;
  options: EatOutOption[];
  chosen: number;
  /** What had been ticked when `eatOut` was asked: see `useRenewed`. */
  trolley: string;
  /** What `eatOut` was given: its answers name lots of this stock. */
  context: { stock: StockItem[]; open: WeekPlan[]; freezerGrams: number };
}

/** The whole stock with the trolley, the other weeks, and what is left of the freezer (WP-4). */
export function context(s: Snapshot, today: DateStr, plan: WeekPlan): EatOutContext {
  const input = weekInput(s, today, plan.weekStart, { plan });
  const ticked = s.list.filter((row) => row.checked && !row.finished);
  const frozen = frozenThisWeek(s.lots, s.moves, s.householdItems, s.ingredients, plan.shoppingDay);
  return {
    ...input,
    stock: stockAfterShopping(ticked, s.stock, s.ingredients, today),
    open: openPlans(s, today).filter((p) => p.id !== plan.id),
    freezerGrams: Math.max(0, input.freezerGrams - frozen),
    bought: s.list.some((row) => row.weekPlanId === plan.id && (row.checked || row.finished)),
  };
}

const stored = (s: Snapshot, date: DateStr): string => JSON.stringify(planAt(s, date) ?? null);
/** The rows that count as bought. */
const trolley = (s: Snapshot): string =>
  JSON.stringify(
    s.list
      .filter((r) => r.checked || r.finished)
      .map((r) => r.id)
      .sort(),
  );
/** What an answer depends on that the other phone may change at any time. */
const seen = (s: Snapshot, date: DateStr): string => stored(s, date) + trolley(s);

export const isCurrent = (s: Snapshot, done: Done): boolean => stored(s, done.request.date) === done.saved;

/** After this long an answer is said to be still on its way, and again while it is. */
const SLOW_MS = 2000;
const AGAIN_MS = 5000;

/** Says that it is still calculating, for as long as `answer` takes; the bar would leave by itself. */
async function patiently<T>(answer: Promise<T>): Promise<T> {
  let said = false;
  let timer = setTimeout(function say() {
    said = true;
    showBar({ message: t('ui.eatingOut.working') });
    timer = setTimeout(say, AGAIN_MS);
  }, SLOW_MS);
  try {
    return await answer;
  } finally {
    clearTimeout(timer);
    if (said) hideBar();
  }
}

/** Asked again if the week or the trolley changed while the answer was worked out. */
async function ask(port: AppPort, today: DateStr, request: Request, base?: WeekPlan) {
  const { who, date, slots, as, kcalAssumed } = request;
  for (let tries = 0; tries < 3; tries++) {
    const s = port.getSnapshot();
    const plan = base ?? planAt(s, date);
    if (!plan) break;
    const given = context(s, today, plan);
    const { options } = await patiently(planEatOut([plan, who, date, slots, as, kcalAssumed, given]));
    if (seen(port.getSnapshot(), date) === seen(s, date)) return { options, plan, given };
  }
  throw new Error('No week to change, or it kept changing');
}

/** With an answer, what it says to freeze goes along: one step, one "Undo". */
async function store(port: AppPort, plan: WeekPlan, freeze?: EatOutOption['freeze']): Promise<Id> {
  const opId = newId();
  const { planInfo, lots } = port.getSnapshot();
  const chains = planInfo.get(plan.id)?.chains ?? [];
  const puts = askToFreeze(freeze ?? [], lots, opId);
  await port.dispatch({ opId, kind: 'savePlan', plan, chains, ...(puts.length > 0 && { puts }) });
  return opId;
}

// ---------------------------------------------------------------- what is shown

let last: Done | null = null;
let changing = false;
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useLastMealOut = (): Done | null => useSyncExternalStore(subscribe, () => last);
export const useChanging = (): boolean => useSyncExternalStore(subscribe, () => changing);
export function setChanging(open: boolean): void {
  changing = open;
  tell();
}

const offerChange = () => ({ label: t('ui.eatingOut.change'), onClick: () => setChanging(true) });

function announce(port: AppPort, done: Done): void {
  last = done;
  tell();
  const option = done.options[done.chosen]!;
  const said = told(port.getSnapshot(), done, option);
  showBar({
    message: unfed(done, option).length ? `${said} ${t('ui.eatingOut.guestsGone')}` : said,
    undo: done.opId,
    actions: [offerChange()],
  });
}

// ---------------------------------------------------------------- the two steps

/** One after the other: the second works on what the first has stored. */
let queue: Promise<void> = Promise.resolve();
const inTurn = (step: () => Promise<void>): Promise<void> =>
  (queue = queue.then(step).catch((error: unknown) => {
    console.error(error);
    showBar({ message: t('ui.eatingOut.notSaved') });
  }));

/** The second tap: the best answer is saved. */
export const eatOutNow = (port: AppPort, today: DateStr, request: Request): Promise<void> =>
  inTurn(async () => {
    const { options, plan, given } = await ask(port, today, request);
    const [best] = options;
    if (JSON.stringify(best!.plan) === JSON.stringify(plan)) return;
    const opId = await store(port, best!.plan, best!.freeze);
    const saved = stored(port.getSnapshot(), request.date);
    const bought = trolley(port.getSnapshot());
    announce(port, {
      opId,
      request,
      before: plan,
      saved,
      options,
      chosen: 0,
      trolley: bought,
      context: used(given),
    });
  });

const used = ({ stock, open, freezerGrams }: EatOutContext) => ({ stock, open, freezerGrams });

/**
 * The answers as the kitchen stands now, in the order they were shown in, so that no row moves; new
 * ones come last. The chosen one keeps the week that is stored.
 */
function renewed(done: Done, found: EatOutOption[]): Pick<Done, 'options' | 'chosen'> {
  const kept = done.options[done.chosen]!;
  const byMove = new Map(found.map((o) => [o.move, o]));
  const options = done.options.flatMap((old, at) => {
    const now = byMove.get(old.move);
    byMove.delete(old.move);
    if (at !== done.chosen) return now ? [now] : [];
    return [now ? { ...now, plan: old.plan, problems: old.problems } : old];
  });
  options.push(...byMove.values());
  return { options, chosen: options.findIndex((o) => o.move === kept.move) };
}

/** Asks `eatOut` again once something has been ticked since: what was to buy may be at home by now. */
export function useRenewed(port: AppPort, today: DateStr, s: Snapshot, done: Done | null): void {
  const isStale = !!done && isCurrent(s, done) && trolley(s) !== done.trolley;
  useEffect(() => {
    if (!isStale) return;
    void inTurn(async () => {
      if (last !== done) return;
      let next: Done = { ...done, trolley: trolley(port.getSnapshot()) };
      try {
        const { options, given } = await ask(port, today, done.request, done.before);
        next = { ...next, ...renewed(done, options), context: used(given) };
      } catch (error) {
        // The old answers stay; nothing was to be saved.
        console.error(error);
      }
      last = next;
      tell();
    });
  }, [isStale, done, port, today]);
}

/**
 * Another answer, or another estimate, in place of the first: the first is taken back and the new one
 * saved, so that one "Undo" gives the week as it was before the meal out.
 */
export const changeChoice = (
  port: AppPort,
  today: DateStr,
  done: Done,
  pick: { option: number } | { kcalAssumed: Record<string, number> },
): Promise<void> =>
  inTurn(async () => {
    const tooLate = () => showBar({ message: t('ui.eatingOut.changedSince') });
    let { options, request, context: kept, trolley: bought } = done;
    let chosen = 'option' in pick ? pick.option : done.chosen;
    if ('kcalAssumed' in pick) {
      request = { ...request, kcalAssumed: pick.kcalAssumed };
      const found = await ask(port, today, request, done.before);
      options = found.options;
      kept = used(found.given);
      bought = trolley(port.getSnapshot());
      // The same thing with the dish, if it is still a choice.
      chosen = Math.max(
        0,
        options.findIndex((o) => o.move === done.options[done.chosen]!.move),
      );
    }
    // Only now: the other phone may have changed the week while the answer was worked out. Undo
    // alone would not see a change to rows that the meal out did not touch.
    if (!isCurrent(port.getSnapshot(), done)) return tooLate();
    try {
      await port.dispatch({ opId: newId(), kind: 'undo', of: done.opId });
    } catch (error) {
      if (!(error instanceof UndoRefused)) throw error;
      // Only so many steps can be taken back, and ticks are steps. The week is as the meal out
      // left it (see above), so the week before it is saved: "Undo" then goes back to that.
      await store(port, done.before);
    }
    let opId: Id;
    try {
      opId = await store(port, options[chosen]!.plan, options[chosen]!.freeze);
    } catch (error) {
      console.error(error);
      return putBack(port, today, done);
    }
    const saved = stored(port.getSnapshot(), request.date);
    announce(port, { ...done, opId, request, saved, options, chosen, context: kept, trolley: bought });
  });

/** The new choice could not be saved after the first was taken back: the first is saved again. */
async function putBack(port: AppPort, today: DateStr, done: Done): Promise<void> {
  try {
    const { plan, freeze } = done.options[done.chosen]!;
    const opId = await store(port, plan, freeze);
    last = { ...done, opId, saved: stored(port.getSnapshot(), done.request.date) };
    tell();
    showBar({ message: t('ui.eatingOut.notSaved'), undo: opId, actions: [offerChange()] });
  } catch (error) {
    console.error(error);
    last = null;
    tell();
    // Now the meal out is gone, and that is what has to be said.
    const again = () => void eatOutNow(port, today, done.request);
    showBar({
      message: t('ui.eatingOut.lost'),
      actions: [{ label: t('ui.eatingOut.again'), onClick: again }],
    });
  }
}

/** The estimates that meals out in this choice already have, so that a second tap keeps them. */
export function estimatesOf(plan: WeekPlan, who: Id[], date: DateStr, slots: Slot[]): Record<string, number> {
  return Object.fromEntries(
    plan.meals.flatMap((m) =>
      m.date === date && who.includes(m.personId) && slots.includes(m.slot) && m.kcalAssumed !== undefined
        ? [[mealKey(m), m.kcalAssumed]]
        : [],
    ),
  );
}
