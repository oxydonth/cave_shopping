// Both phones built the same week: both plans in a few words, and a choice (WP-6).
import { useState } from 'react';
import type { WeekPlan } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { Badge, Button, Card, showBar } from '../base/index.ts';
import { dishTitle } from '../model/names.ts';
import { planAt } from '../model/plans.ts';
import { newId, usePort, useSnapshot, type Snapshot } from '../port.ts';
import styles from './status.module.css';

function dinners(s: Snapshot, plan: WeekPlan): string {
  const dishes = plan.meals
    .filter((m) => m.slot === 'dinner' && m.kind === 'batch')
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((m) => s.recipes.get(plan.batches.find((b) => b.id === m.batchId)?.recipeId ?? ''))
    .map((recipe) => (recipe ? dishTitle(recipe) : t('ui.status.unknownDish')));
  return [...new Set(dishes)].join(', ');
}

export function TwoPlans() {
  const port = usePort();
  const s = useSnapshot((snapshot) => snapshot);
  const [busy, setBusy] = useState(false);
  const choose = async (planId: string, number: number) => {
    const opId = newId();
    setBusy(true);
    try {
      await port.dispatch({ opId, kind: 'choosePlan', planId });
      showBar({ message: t('ui.status.chosen', { number }), undo: opId });
    } catch {
      showBar({ message: t('ui.settings.notSaved') });
    }
    setBusy(false);
  };
  return s.sync.planConflicts.map((conflict) => (
    <Card
      key={conflict.weekStart}
      title={t('ui.status.twoPlansFrom', { day: formatDate(conflict.weekStart, 'day') })}
    >
      <p>{t('ui.status.twoPlansText')}</p>
      {conflict.planIds.map((planId, index) => {
        const plan = s.plans.find((p) => p.id === planId);
        if (!plan) return null;
        const cooked = plan.batches.filter((b) => b.cooked).length;
        const number = index + 1;
        return (
          <div key={planId} className={styles.plan}>
            <h3>
              {t('ui.status.plan', { number })}{' '}
              {planAt(s, plan.weekStart) === plan && <Badge>{t('ui.status.inUse')}</Badge>}
            </h3>
            <p>{t('ui.status.dinners', { dishes: dinners(s, plan) })}</p>
            <p>
              {t('ui.status.shopping', { day: formatDate(plan.shoppingDay, 'weekday') })}
              {cooked > 0 && ` · ${tn('ui.status.cooked', cooked)}`}
            </p>
            <Button disabled={busy} onClick={() => void choose(planId, number)}>
              {t('ui.status.use')} · {t('ui.status.plan', { number })}
            </Button>
          </div>
        );
      })}
    </Card>
  ));
}
