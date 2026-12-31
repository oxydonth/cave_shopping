// The other phone's changes never move rows by themselves (as on the list): the week
// stays as it was, with "2 changes · Show". This phone's own changes show at once.
import { useState, useSyncExternalStore } from 'react';
import { mealKey } from '../model/logic.ts';
import type { AppPort, Snapshot } from '../port.ts';

/** What moves the page is as it was; the state of the connection stays live. */
const merge = (held: Snapshot, live: Snapshot): Snapshot => ({
  ...live,
  plans: held.plans,
  planInfo: held.planInfo,
  people: held.people,
  planningPeople: held.planningPeople,
  profiles: held.profiles,
  recipes: held.recipes,
  ingredients: held.ingredients,
  cookLogs: held.cookLogs,
  settings: held.settings,
  listOutOfDate: held.listOutOfDate,
  sync: { ...live.sync, planConflicts: held.sync.planConflicts },
});

const look = (s: Snapshot): string =>
  JSON.stringify([
    s.plans,
    [...s.planInfo].map(([id, info]) => [id, info.chosenAt]),
    s.people,
    s.cookLogs,
    s.settings,
    s.sync.planConflicts,
    s.listOutOfDate,
  ]);

/** Each meal of the day with its dish and guests. */
function meals(s: Snapshot): Map<string, string> {
  const found = new Map<string, string>();
  for (const plan of s.plans) {
    for (const meal of plan.meals) {
      const batch = plan.batches.find((b) => b.id === meal.batchId);
      const guests = plan.guests.filter(
        (g) => g.date === meal.date && g.slot === meal.slot && g.batchId === meal.batchId,
      );
      const at = `${meal.date}|${meal.slot}`;
      const what = JSON.stringify([mealKey(meal), meal.kind, batch?.recipeId, batch?.cooked, guests]);
      found.set(at, (found.get(at) ?? '') + what);
    }
  }
  return found;
}

/** How many meals are not as shown; at least 1 if anything else differs. */
function changes(shown: Snapshot, live: Snapshot): number {
  const [was, is] = [meals(shown), meals(live)];
  const all = new Set([...was.keys(), ...is.keys()]);
  return Math.max(1, [...all].filter((at) => was.get(at) !== is.get(at)).length);
}

function createStore(port: AppPort) {
  let last = port.getSnapshot();
  let before = last;
  let held: Snapshot | null = null;
  // Held until it is known whose change it is.
  let tentative = false;
  let pending = false;
  let synced = false;
  let cache: { held: Snapshot; live: Snapshot; view: Snapshot } | null = null;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) listener();
  };

  const view = (): Snapshot => {
    const live = port.getSnapshot();
    if (!held) return live;
    if (cache?.held !== held || cache.live !== live) cache = { held, live, view: merge(held, live) };
    return cache.view;
  };
  const release = () => {
    held = null;
    tentative = false;
    tell();
  };
  const settle = () => {
    pending = false;
    const fromOther = synced;
    synced = false;
    if (!held) return;
    if (fromOther) {
      tentative = false;
      // Nothing to move on a page that showed no week, or if nothing shown differs.
      if (!held.plans.length || look(held) === look(port.getSnapshot())) release();
      else tell();
    } else if (tentative || look(before) !== look(port.getSnapshot())) release();
  };
  const changed = () => {
    const next = port.getSnapshot();
    if (next === last) return;
    if (!pending) {
      pending = true;
      before = last;
      if (!held) {
        held = before;
        tentative = true;
      }
      // `onSynced` comes right after the data it is about.
      setTimeout(settle);
    }
    last = next;
  };

  let stop = () => {};
  return {
    view,
    waiting: (): number => (held && !tentative ? changes(held, port.getSnapshot()) : 0),
    show: release,
    subscribe(listener: () => void) {
      if (!listeners.size) {
        last = port.getSnapshot();
        const stopData = port.subscribe(changed);
        const stopSync = port.onSynced(() => {
          synced = true;
        });
        stop = () => {
          stopData();
          stopSync();
        };
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) stop();
      };
    },
  };
}

export function useHeldWeek(port: AppPort) {
  const [store] = useState(() => createStore(port));
  const shown = useSyncExternalStore(store.subscribe, store.view);
  const waiting = useSyncExternalStore(store.subscribe, store.waiting);
  return { shown, view: store.view, waiting, show: store.show };
}
