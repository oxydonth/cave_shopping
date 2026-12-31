// Example only (step 2f): a sheet, `eatOut`, one saved step with Undo. No route of its own.
import { useState } from 'react';
import { t } from '../../i18n/index.ts';
import { Button, Sheet, showBar } from '../base/index.ts';
import { eatOut } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { newId, usePort, useToday } from '../port.ts';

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
    const [best] = eatOut(
      plan,
      who,
      date,
      ['dinner'],
      'eatenOut',
      {},
      {
        ...plan,
        people: s.planningPeople,
        recipes: s.recipes,
        ingredients: s.ingredients,
        stock: s.stock,
        seed: 1,
        freezerGrams: s.settings.freezerGrams,
        cookDays: 5,
        keep: { batches: [], meals: [] },
        recentRecipes: [],
        guests: plan.guests,
        timeLimits: s.settings.timeLimits,
        ratings: {},
        today,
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
