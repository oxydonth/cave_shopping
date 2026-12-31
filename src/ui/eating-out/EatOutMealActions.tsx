// Step 2f owns this: "Eat out" and "Skip" in step 2b's meal sheet (WP-6, "Eating out
// and skipping"). Stand-in: marks the meals only, no `eatOut`.
import { t } from '../../i18n/index.ts';
import type { Id } from '../../domain/types.ts';
import { Button, showBar } from '../base/index.ts';
import { mealKey } from '../model/logic.ts';
import { personName } from '../model/names.ts';
import { newId, usePort, useSnapshot } from '../port.ts';
import styles from './eating-out.module.css';

export function EatOutMealActions({
  planId,
  mealKey: key,
  onDone,
}: {
  planId: Id;
  mealKey: string;
  /** Close the meal sheet. */
  onDone: () => void;
}) {
  const port = usePort();
  const profiles = useSnapshot((s) => s.profiles);
  const set = async (who: Id[], kind: 'eatenOut' | 'skipped') => {
    onDone();
    const s = port.getSnapshot();
    const plan = s.plans.find((p) => p.id === planId);
    const tapped = plan?.meals.find((m) => mealKey(m) === key);
    if (!plan || !tapped) return;
    const meals = plan.meals.map((m) =>
      m.date === tapped.date && m.slot === tapped.slot && who.includes(m.personId)
        ? { personId: m.personId, date: m.date, slot: m.slot, kind }
        : m,
    );
    const opId = newId();
    const chains = s.planInfo.get(planId)?.chains ?? [];
    await port.dispatch({ opId, kind: 'savePlan', plan: { ...plan, meals }, chains });
    showBar({ message: t('ui.eatingOut.changed'), undo: opId });
  };
  const choices = [
    ...profiles.map((p) => ({ name: personName(profiles, p.personId), who: [p.personId] })),
    { name: t('ui.eatingOut.both'), who: profiles.map((p) => p.personId) },
  ];
  return (
    <>
      {(['eatenOut', 'skipped'] as const).map((kind) => {
        const out = kind === 'eatenOut';
        const label = t(out ? 'ui.eatingOut.button' : 'ui.eatingOut.skipRow');
        return (
          <div key={kind} className={styles.row} role="group" aria-label={label}>
            <span className={styles.label} aria-hidden="true">
              {label}
            </span>
            {choices.map(({ name, who }) => (
              <Button
                key={who.join()}
                className={styles.choice}
                aria-label={t(out ? 'ui.eatingOut.out' : 'ui.eatingOut.skip', { name })}
                onClick={() => void set(who, kind)}
              >
                {name}
              </Button>
            ))}
          </div>
        );
      })}
    </>
  );
}
