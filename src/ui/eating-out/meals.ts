// From a tap to a stored week (WP-6, "Eating out and skipping"): `eatOut` in the planner's
// worker, its best answer saved as one step with a bar, and "Change" to another answer.
import { useSyncExternalStore } from 'react';
import type { DateStr, Id, Slot, StockItem, WeekPlan } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { showBar } from '../base/index.ts';
import { openPlans } from '../model/deriveList.ts';
import { frozenThisWeek } from '../model/inventory.ts';
import { mealKey, stockAfterShopping, type EatOutContext, type EatOutOption } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { planEatOut } from '../planner/client.ts';
import { newId, UndoRefused, type AppPort, type Snapshot } from '../port.ts';
import { weekInput } from '../week/index.ts';
import { told } from './told.ts';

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
  /** What `eatOut` was given, for the effect of each answer on the list. */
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
/** What an answer depends on that the other phone may change at any time. */
const seen = (s: Snapshot, date: DateStr): string =>
  stored(s, date) + JSON.stringify(s.list.filter((r) => r.checked || r.finished).map((r) => r.id));

export const isCurrent = (s: Snapshot, done: Done): boolean => stored(s, done.request.date) === done.saved;

/** Asked again if the week or the trolley changed while the answer was worked out. */
async function ask(port: AppPort, today: DateStr, request: Request, base?: WeekPlan) {
  const { who, date, slots, as, kcalAssumed } = request;
  for (let tries = 0; tries < 3; tries++) {
    const s = port.getSnapshot();
    const plan = base ?? planAt(s, date);
    if (!plan) break;
    const given = context(s, today, plan);
    const { options } = await planEatOut([plan, who, date, slots, as, kcalAssumed, given]);
    if (seen(port.getSnapshot(), date) === seen(s, date)) return { options, plan, given };
  }
  throw new Error('No week to change, or it kept changing');
}

async function store(port: AppPort, plan: WeekPlan): Promise<Id> {
  const opId = newId();
  const chains = port.getSnapshot().planInfo.get(plan.id)?.chains ?? [];
  await port.dispatch({ opId, kind: 'savePlan', plan, chains });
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

function announce(port: AppPort, done: Done): void {
  last = done;
  tell();
  showBar({
    message: told(port.getSnapshot(), done, done.options[done.chosen]!),
    undo: done.opId,
    actions: [{ label: t('ui.eatingOut.change'), onClick: () => setChanging(true) }],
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
    const opId = await store(port, best!.plan);
    const saved = stored(port.getSnapshot(), request.date);
    const { stock, open, freezerGrams } = given;
    const kept = { stock, open, freezerGrams };
    announce(port, { opId, request, before: plan, saved, options, chosen: 0, context: kept });
  });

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
    if (!isCurrent(port.getSnapshot(), done)) return tooLate();
    let { options, request, context: kept } = done;
    let chosen = 'option' in pick ? pick.option : done.chosen;
    if ('kcalAssumed' in pick) {
      request = { ...request, kcalAssumed: pick.kcalAssumed };
      const found = await ask(port, today, request, done.before);
      options = found.options;
      const { stock, open, freezerGrams } = found.given;
      kept = { stock, open, freezerGrams };
      // The same thing with the dish, if it is still a choice.
      chosen = Math.max(
        0,
        options.findIndex((o) => o.move === done.options[done.chosen]!.move),
      );
    }
    try {
      await port.dispatch({ opId: newId(), kind: 'undo', of: done.opId });
    } catch (error) {
      if (error instanceof UndoRefused) return tooLate();
      throw error;
    }
    let opId: Id;
    try {
      opId = await store(port, options[chosen]!.plan);
    } catch (error) {
      // Back to the answer that was stored, so that a failed save changes nothing.
      const again = await store(port, done.options[done.chosen]!.plan);
      last = { ...done, opId: again, saved: stored(port.getSnapshot(), request.date) };
      throw error;
    }
    const saved = stored(port.getSnapshot(), request.date);
    announce(port, { ...done, opId, request, saved, options, chosen, context: kept });
  });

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
