// One tap on the Stock page or while entering: stored as one step, with "Undo". Worked out
// from the newest data, not from what the page shows, so that nothing the other phone has
// used up comes back.
import { useRef } from 'react';
import type { Id, StockAction } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { showBar } from '../base/index.ts';
import { toWrites } from '../model/inventory.ts';
import { newId, usePort, useToday, type Snapshot } from '../port.ts';

/**
 * Gives `true` once stored. `actions` returns `null` if what was tapped is not there any
 * more. A second tap while the first is being saved does nothing.
 */
export function useStore() {
  const port = usePort();
  const today = useToday();
  const saving = useRef(false);
  return async (
    actions: (s: Snapshot) => StockAction[] | null,
    /** What the bar says; as a function where that is read from what was stored. */
    said: string | ((after: Snapshot) => string),
  ): Promise<boolean> => {
    if (saving.current) return false;
    const s = port.getSnapshot();
    const wanted = actions(s);
    if (!wanted) {
      showBar({ message: t('stock.freeze.gone') });
      return false;
    }
    const opId: Id = newId();
    const puts = toWrites(wanted, s.lots, s.moves, s.ingredients, opId, today);
    if ('refused' in puts) {
      showBar({ message: t('stock.freeze.failed') });
      return false;
    }
    saving.current = true;
    try {
      await port.dispatch({ opId, kind: 'rows', puts });
      showBar({ message: typeof said === 'string' ? said : said(port.getSnapshot()), undo: opId });
      return true;
    } catch {
      showBar({ message: t('stock.freeze.failed') });
      return false;
    } finally {
      saving.current = false;
    }
  };
}
