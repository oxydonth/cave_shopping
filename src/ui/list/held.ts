// Rows never move under the thumb: what the other phone ticks shows at once, in its
// place; everything else it changes waits behind "2 changes · Show".
import { useCallback, useEffect, useState } from 'react';
import type { Id, ListItem } from '../../domain/types.ts';
import { usePort, useSnapshot } from '../port.ts';

export interface Held {
  /** As shown before the other phone's change; `null`: not shown yet. */
  old: ReadonlyMap<Id, ListItem | null>;
  /** Ticked by the other phone while the list was open: they stay where they are. */
  stay: ReadonlySet<Id>;
}
const NOTHING: Held = { old: new Map(), stay: new Set() };

/** What waits is what is not a tick. */
const look = (row: ListItem) =>
  JSON.stringify([row.text, row.packs, row.chain, row.neededGrams, row.finished !== null]);

export function hold(held: Held, before: readonly ListItem[], now: readonly ListItem[]): Held {
  const old = new Map(held.old);
  const stay = new Set(held.stay);
  const was = new Map(before.map((r) => [r.id, r]));
  for (const row of now) {
    const prior = was.get(row.id);
    was.delete(row.id);
    if (row.checked && !prior?.checked) stay.add(row.id);
    if (!row.checked) stay.delete(row.id);
    if (!prior) {
      if (!old.has(row.id)) old.set(row.id, null);
      continue;
    }
    const shown = old.get(row.id);
    if (shown && look(shown) === look(row)) old.delete(row.id);
    else if (!old.has(row.id) && look(prior) !== look(row)) old.set(row.id, prior);
  }
  for (const [id, row] of was) {
    // Added and gone again before anybody saw it.
    if (old.get(id) === null) old.delete(id);
    else if (!old.has(id)) old.set(id, row);
  }
  return { old, stay };
}

/** The rows to show: those held back as they were, with the ticks of now. */
export function shownRows(live: readonly ListItem[], old: Held['old']): ListItem[] {
  const gone = new Map([...old].filter((entry): entry is [Id, ListItem] => entry[1] !== null));
  const shown = live.flatMap((row) => {
    if (!old.has(row.id)) return [row];
    gone.delete(row.id);
    const prior = old.get(row.id);
    return prior ? [{ ...prior, checked: row.checked, checkedPacks: row.checkedPacks }] : [];
  });
  return [...shown, ...gone.values()];
}

export function useHeldList() {
  const port = usePort();
  const live = useSnapshot((s) => s.list);
  const [held, setHeld] = useState(NOTHING);

  useEffect(() => {
    let before = port.getSnapshot().list;
    let now = before;
    let fresh = false;
    const stopData = port.subscribe(() => {
      const next = port.getSnapshot().list;
      if (next === now) return;
      // What a sync brings may come in two steps: the rows themselves, then the list
      // derived from them. Both belong to what was shown before the first.
      if (!fresh) {
        before = now;
        // `onSynced` comes right after the data it is about.
        setTimeout(() => (fresh = false));
      }
      now = next;
      fresh = true;
    });
    // Whatever tables it names: the list may have changed because the week did.
    const stopSync = port.onSynced(() => {
      if (!fresh) return;
      fresh = false;
      const [prior, next] = [before, now];
      setHeld((h) => hold(h, prior, next));
    });
    return () => {
      stopData();
      stopSync();
    };
  }, [port]);

  /** A row this phone changes is shown as it is from then on. */
  const touched = useCallback((id: Id) => {
    setHeld((h) => {
      if (!h.old.has(id) && !h.stay.has(id)) return h;
      const old = new Map(h.old);
      const stay = new Set(h.stay);
      old.delete(id);
      stay.delete(id);
      return { old, stay };
    });
  }, []);

  return {
    live,
    rows: shownRows(live, held.old),
    stay: held.stay,
    waiting: held.old.size,
    show: () => setHeld(NOTHING),
    touched,
  };
}
