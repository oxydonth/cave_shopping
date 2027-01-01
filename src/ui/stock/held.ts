// The other phone's changes never move rows by themselves (as on the list and the week):
// what is at home stays as it was, with "2 changes · Show". This phone's own show at once.
import { useState, useSyncExternalStore } from 'react';
import type { AppPort, Snapshot } from '../port.ts';
import { stockRows } from './rows.ts';

const merge = (held: Snapshot, live: Snapshot): Snapshot => ({
  ...live,
  lots: held.lots,
  moves: held.moves,
  stock: held.stock,
});

/** What each row says. */
const rows = (s: Snapshot): Map<string, string> =>
  new Map(
    stockRows(s).map(({ lot, item, dates }) => [
      lot.id,
      JSON.stringify([Math.round(item.grams), item.place, item.useBy, item.opened, item.thawed, dates.by]),
    ]),
  );

function changes(shown: Snapshot, live: Snapshot): number {
  const [was, is] = [rows(shown), rows(live)];
  return [...new Set([...was.keys(), ...is.keys()])].filter((id) => was.get(id) !== is.get(id)).length;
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
      // Nothing to move on an empty page, or where no row differs.
      if (!held.stock.length || !changes(held, port.getSnapshot())) release();
      else tell();
    } else if (tentative || changes(before, port.getSnapshot())) release();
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

export function useHeldStock(port: AppPort) {
  const [store] = useState(() => createStore(port));
  const shown = useSyncExternalStore(store.subscribe, store.view);
  const waiting = useSyncExternalStore(store.subscribe, store.waiting);
  return { shown, waiting, show: store.show };
}
