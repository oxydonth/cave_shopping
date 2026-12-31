// Saving from a settings page: one change is one undoable step; a change that affects
// the planned dishes offers "Update this week?" and never changes them by itself.
import { useState, useSyncExternalStore } from 'react';
import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { showBar } from '../base/index.ts';
import { ThisWeekSheet } from '../foods/index.ts';
import { newId, usePort, useToday, type Change } from '../port.ts';
import styles from './settings.module.css';

type WithoutId<T> = T extends unknown ? Omit<T, 'opId'> : never;
export type Step = WithoutId<Exclude<Change, { kind: 'undo' }>>;

let sheetOpen = false;
const listeners = new Set<() => void>();
const setSheet = (open: boolean) => {
  sheetOpen = open;
  for (const listener of listeners) listener();
};
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};

/** On every settings page, as the bar outlives the page it was shown on. */
export function ThisWeek() {
  const open = useSyncExternalStore(subscribe, () => sheetOpen);
  return <ThisWeekSheet open={open} onClose={() => setSheet(false)} />;
}

export function NotSaved({ failed }: { failed: boolean }) {
  return failed ? (
    <p role="alert" className={styles.error}>
      {t('ui.settings.notSaved')}
    </p>
  ) : null;
}

/** Stores without a bar, as in the first start. `false`: refused, `failed` then says so. */
export function useStore() {
  const port = usePort();
  const [failed, setFailed] = useState(false);
  const store = async (step: Step, opId = newId()): Promise<boolean> => {
    try {
      await port.dispatch({ ...step, opId } as Change);
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  };
  return { store, failed };
}

export function useSave() {
  const port = usePort();
  const today = useToday();
  const { store, failed } = useStore();
  /** The bar for a step that is stored: Undo, and "Update this week?" if it matters. */
  const announce = (opId: Id, o: { planning?: boolean; message?: string } = {}) => {
    const planned = port
      .getSnapshot()
      .plans.some((p) => p.batches.some((b) => !b.cooked && b.cookDate >= today));
    showBar({
      message: o.message ?? t('ui.settings.saved'),
      undo: opId,
      ...(o.planning &&
        planned && { actions: [{ label: t('ui.settings.updateWeek'), onClick: () => setSheet(true) }] }),
    });
  };
  const save = async (step: Step, o?: Parameters<typeof announce>[1]): Promise<boolean> => {
    const opId = newId();
    if (!(await store(step, opId))) return false;
    announce(opId, o);
    return true;
  };
  return { save, announce, failed };
}
