// Saving from a settings page: one change is one undoable step; a change that affects
// the planned dishes offers "Update this week?" and never changes them by itself.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { hideBar, showBar } from '../base/index.ts';
import { ThisWeekSheet } from '../foods/index.ts';
import { affectedMeals } from '../model/affected.ts';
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
  // Not still open when somebody comes back from swapping a dish.
  useEffect(() => () => setSheet(false), []);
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
  const navigate = useNavigate();
  const { store, failed } = useStore();
  const update = () => {
    if (listeners.size > 0) return setSheet(true);
    // The bar outlived the settings: the week itself names the dishes.
    hideBar();
    void navigate('/week');
  };
  /** The bar for a step that is stored: Undo, and "Update this week?" if it matters. */
  const announce = (opId: Id, o: { planning?: boolean; message?: string } = {}) => {
    const s = port.getSnapshot();
    const planned =
      s.plans.some((p) => p.batches.some((b) => !b.cooked && b.cookDate >= today)) ||
      affectedMeals(s, today).length > 0;
    showBar({
      message: o.message ?? t('ui.settings.saved'),
      undo: opId,
      ...(o.planning && planned && { actions: [{ label: t('ui.settings.updateWeek'), onClick: update }] }),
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
