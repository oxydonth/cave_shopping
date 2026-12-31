// The notes of the week itself above the days: next week, what is eaten every day.
import type { DateStr, WeekPlan } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { Button, Card } from '../base/index.ts';
import { addDays, diffDays, shoppingDayFor } from '../model/logic.ts';
import { dishTitle, personName } from '../model/names.ts';
import { planAt } from '../model/plans.ts';
import { USUAL_SLOTS, usualDish, usualMissing, type UsualSlot } from '../model/usual.ts';
import { weekDates } from '../model/weekView.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { save } from './savePlan.ts';

/** From two days before the next shopping day, while next week has no plan. */
export function PlanNextCard({ thisStart, onPlan }: { thisStart: DateStr; onPlan: () => void }) {
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const next = addDays(thisStart, 7);
  const trip = shoppingDayFor(next, s.settings.shoppingWeekday, s.settings.holidayRegion);
  if (planAt(s, next) || diffDays(today, trip) > 2) return null;
  return (
    <Card>
      <p>{t('ui.week.planNext')}</p>
      <Button onClick={onPlan}>{t('ui.week.planNextDo')}</Button>
    </Card>
  );
}

export function UsualCards({ plan, onUpdate }: { plan: WeekPlan; onUpdate: () => void }) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  // Usual dishes that no longer fit are said, not planned.
  const unfit = s.planningPeople.flatMap((person) =>
    USUAL_SLOTS.flatMap((slot) => {
      const usual = person.usual[slot];
      const found = usual && usualDish(s.recipes, s.ingredients, person, usual.recipeId);
      return found && !found.fits ? [{ person, slot, recipe: found.recipe }] : [];
    }),
  );
  const stop = async (id: string, slot: UsualSlot, dish: string) => {
    // From the newest data: what this card shows may wait behind "Show".
    const usual = { ...port.getSnapshot().people.find((p) => p.id === id)!.usual };
    delete usual[slot];
    const name = personName(s.profiles, id);
    const said = t('ui.week.everyDayStopped', { name, dish });
    await save(port, { kind: 'savePerson', id, patch: { usual } }, said);
  };
  const ahead = weekDates(plan.weekStart).filter((d) => d >= today);
  return (
    <>
      {unfit.map(({ person, slot, recipe }) => (
        <Card key={`${person.id}-${slot}`}>
          <p>{t('ui.week.noFit', { dish: dishTitle(recipe), name: personName(s.profiles, person.id) })}</p>
          <Button onClick={() => void stop(person.id, slot, dishTitle(recipe))}>{t('ui.week.stop')}</Button>
        </Card>
      ))}
      {usualMissing(plan, ahead, s.planningPeople, s.recipes, s.ingredients) && (
        <Card>
          <p>{t('ui.week.updateWeek')}</p>
          <Button onClick={onUpdate}>{t('ui.week.updateWeekDo')}</Button>
        </Card>
      )}
    </>
  );
}
