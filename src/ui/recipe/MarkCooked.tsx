// "Mark as cooked", for the cooking pages and for the meal sheet (step 2b). Once the
// batch is cooked it says so, with the panels that ask how it was.
import { useState } from 'react';
import { Link } from 'react-router';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import type { Id } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, showBar, type ButtonVariant } from '../base/index.ts';
import { cookUses } from '../model/inventory.ts';
import { diffDays } from '../model/logic.ts';
import { findBatch } from '../model/recipeView.ts';
import { weighPath } from '../paths.ts';
import { newId, usePort, useSnapshot, useToday } from '../port.ts';
import styles from './recipe.module.css';
import { useWeighing, type CookedPot } from './weighing.ts';

/** For 3 days the question stays; after that the meal is history. */
const ASK_DAYS = 3;

/** The batch just marked here: its confirmation takes the focus of the button that is gone. */
let marked: Id | null = null;

export function MarkCooked({
  batchId,
  logs,
  variant,
  disabled,
  cookedNow,
}: {
  batchId: Id;
  /** The pots of the weighing page; elsewhere what was typed there is read. */
  logs?: CookedPot[];
  variant?: ButtonVariant;
  disabled?: boolean;
  /** Set by the cooking pages. Elsewhere a dish of a past day was cooked on that day. */
  cookedNow?: boolean;
}) {
  const port = usePort();
  const today = useToday();
  const [busy, setBusy] = useState(false);
  const weighing = useWeighing(batchId);
  const wrong = !logs && !!weighing?.blocked;
  const batch = useSnapshot((s) => findBatch(s.plans, batchId)?.batch);
  const cookedOn = useSnapshot((s) => s.cookLogs.find((l) => l.batchId === batchId)?.cookedOn);
  if (!batch) return null;

  const unmark = async () => {
    const opId = newId();
    setBusy(true);
    try {
      await port.dispatch({ opId, kind: 'uncook', batchId });
      showBar({ message: t('ui.recipe.uncooked'), undo: opId });
    } catch {
      showBar({ message: t('ui.recipe.notSaved') });
    } finally {
      setBusy(false);
    }
  };

  if (batch.cooked) {
    const day = cookedOn ?? batch.cookDate;
    return (
      <div className={styles.cooked}>
        <p
          role="status"
          tabIndex={-1}
          ref={(node) => {
            if (!node || marked !== batchId) return;
            marked = null;
            node.focus({ preventScroll: true });
            // Clear of the bar and the button at the bottom, once the bar is there.
            // jsdom has no scrolling.
            requestAnimationFrame(() => node.scrollIntoView?.({ block: 'center' }));
          }}
        >
          {t('ui.recipe.cookedOn', { day: formatDate(day, 'weekday') })}
        </p>
        <Button variant="quiet" disabled={busy} onClick={() => void unmark()}>
          {t('ui.recipe.uncook')}
        </Button>
        {diffDays(day, today) < ASK_DAYS && (
          <SlotPanels place="MealExtras" props={{ recipeId: batch.recipeId, date: day }} />
        )}
      </div>
    );
  }

  const mark = async () => {
    const s = port.getSnapshot();
    const found = findBatch(s.plans, batchId);
    if (!found) return;
    const others = s.plans.filter((p) => p.id !== found.plan.id);
    const pots = logs ?? weighing?.cooked ?? [];
    // Marked late, the planned day counts: a kept portion must not look newer than it is.
    const planned = found.batch.cookDate;
    const cookedOn = !cookedNow && diffDays(planned, today) > 0 ? planned : today;
    const { stock, recipes, ingredients, lots } = s;
    const batches = cookUses(found.plan, [batchId], others, stock, recipes, ingredients, today, {
      on: cookedOn,
      lots,
    });
    const opId = newId();
    setBusy(true);
    marked = batchId;
    try {
      await port.dispatch({
        opId,
        kind: 'cookBatch',
        batches,
        // Stored with "cooked": what was taken from the fridge is what the pot says it holds.
        swaps: { [batchId]: found.batch.swaps ?? {} },
        logs: pots.map((log) => ({ ...log, batchId, cookedOn })),
      });
      showBar({ message: t('ui.recipe.markedCooked'), undo: opId });
    } catch {
      marked = null;
      showBar({ message: t('ui.recipe.notSaved') });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {wrong && (
        <Link className={styles.check} to={weighPath(batchId)}>
          {t('ui.recipe.checkReadings')}
        </Link>
      )}
      <Button variant={variant} disabled={disabled || wrong || busy} onClick={() => void mark()}>
        {t('ui.recipe.cooked')}
      </Button>
    </>
  );
}
