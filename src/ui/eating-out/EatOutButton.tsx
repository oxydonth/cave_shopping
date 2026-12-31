// Example only (step 2f): a sheet, `eatOut`, one saved step with Undo. No route of its own.
import { useState } from 'react';
import { t } from '../../i18n/index.ts';
import { Button, Sheet, showBar } from '../base/index.ts';
import { frozenThisWeek } from '../model/inventory.ts';
import { eatOut } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { newId, usePort, useToday } from '../port.ts';
import { weekInput } from '../week/index.ts';

export function EatOutButton({ date }: { date: string }) {
  const port = usePort();
  const today = useToday();
  const [open, setOpen] = useState(false);

  const dinnerForBoth = async () => {
    setOpen(false);
    const s = port.getSnapshot();
    const plan = planAt(s, date);
    if (!plan) return;
    const who = s.people.map((p) => p.id);
    const input = weekInput(s, today, plan.weekStart, { plan });
    const [best] = eatOut(
      plan,
      who,
      date,
      ['dinner'],
      'eatenOut',
      {},
      {
        ...input,
        // What is left of this week's limit.
        freezerGrams: Math.max(
          0,
          input.freezerGrams -
            frozenThisWeek(s.lots, s.moves, s.householdItems, s.ingredients, plan.shoppingDay),
        ),
        bought: s.list.some((i) => i.checked),
      },
    ).options;
    const opId = newId();
    const chains = s.planInfo.get(plan.id)?.chains ?? [];
    await port.dispatch({ opId, kind: 'savePlan', plan: best!.plan, chains });
    showBar({ message: t('ui.eatingOut.done'), undo: opId });
  };

  return (
    <>
      <Button onClick={() => setOpen(true)}>{t('ui.eatingOut.button')}</Button>
      <Sheet open={open} title={t('ui.eatingOut.title')} onClose={() => setOpen(false)}>
        <Button onClick={() => void dinnerForBoth()}>{t('ui.eatingOut.evening')}</Button>
      </Sheet>
    </>
  );
}
