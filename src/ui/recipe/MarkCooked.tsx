// "Mark as cooked", for the cooking pages and for the meal sheet (step 2b). Once the
// batch is cooked it says so, with the panels that ask how it was.
import { useState } from 'react';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import type { CookLog, Id } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, showBar, type ButtonVariant } from '../base/index.ts';
import { cookUses } from '../model/inventory.ts';
import { diffDays } from '../model/logic.ts';
import { findBatch } from '../model/recipeView.ts';
import { newId, usePort, useSnapshot, useToday } from '../port.ts';
import styles from './recipe.module.css';

/** For 3 days the question stays; after that the meal is history. */
const ASK_DAYS = 3;

export function MarkCooked({
  batchId,
  logs,
  variant,
  disabled,
  cookedNow,
}: {
  batchId: Id;
  /** The weighed pots; without them one log that only says the day. */
  logs?: Pick<CookLog, 'group' | 'netGrams' | 'potId'>[];
  variant?: ButtonVariant;
  disabled?: boolean;
  /** Set by the cooking pages. Elsewhere a dish of a past day was cooked on that day. */
  cookedNow?: boolean;
}) {
  const port = usePort();
  const today = useToday();
  const [busy, setBusy] = useState(false);
  const batch = useSnapshot((s) => findBatch(s.plans, batchId)?.batch);
  const cookedOn = useSnapshot((s) => s.cookLogs.find((l) => l.batchId === batchId)?.cookedOn);
  if (!batch) return null;

  if (batch.cooked) {
    const day = cookedOn ?? batch.cookDate;
    return (
      <div className={styles.cooked}>
        <p role="status">{t('ui.recipe.cookedOn', { day: formatDate(day, 'weekday') })}</p>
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
    const batches = cookUses(found.plan, [batchId], others, s.stock, s.recipes, s.ingredients, today);
    const weighed = logs?.length ? logs : [{ group: null, netGrams: null, potId: null }];
    // Marked late, the planned day counts: a kept portion must not look newer than it is.
    const planned = found.batch.cookDate;
    const cookedOn = !cookedNow && diffDays(planned, today) > 0 ? planned : today;
    const opId = newId();
    setBusy(true);
    try {
      await port.dispatch({
        opId,
        kind: 'cookBatch',
        batches,
        logs: weighed.map((log) => ({ ...log, batchId, cookedOn })),
      });
      showBar({ message: t('ui.recipe.markedCooked'), undo: opId });
    } catch {
      showBar({ message: t('ui.recipe.notSaved') });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant={variant} disabled={disabled || busy} onClick={() => void mark()}>
      {t('ui.recipe.cooked')}
    </Button>
  );
}
