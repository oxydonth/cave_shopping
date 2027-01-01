// What the shown week misses although other amounts were found to meet it, such as after both
// phones added guests. A meal out that does it is no news, and what nothing was found for is not
// named here.
import { useMemo } from 'react';
import type { WeekPlan } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { Card } from '../base/index.ts';
import { useSnapshot, useToday } from '../port.ts';
import { problemText } from './problemText.ts';
import { reachable } from './reachable.ts';

export function Missed({ plan }: { plan: WeekPlan }) {
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const { planningPeople, recipes, ingredients } = s;
  const problems = s.problems[plan.id];
  const met = useMemo(
    () => reachable(plan, problems ?? [], planningPeople, recipes, ingredients, today),
    [plan, problems, planningPeople, recipes, ingredients, today],
  );
  const texts = new Set(met.map((p) => problemText(p, s)));
  if (texts.size === 0) return null;
  return (
    <Card title={t('ui.status.broken')}>
      {[...texts].map((text) => (
        <p key={text}>{text}</p>
      ))}
    </Card>
  );
}
