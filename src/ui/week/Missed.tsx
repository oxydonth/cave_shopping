// What the shown week misses although it could be met, such as after both phones added guests
// and the amounts were worked out anew. A meal out that does it is no news.
import type { Problem, WeekPlan } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { Card } from '../base/index.ts';
import { addDays } from '../model/logic.ts';
import { useSnapshot, useToday } from '../port.ts';
import { problemText } from './problemText.ts';

const MISSES: readonly Problem['code'][] = ['dayOver', 'dayUnder', 'weekOver', 'weekUnder', 'proteinLow'];

export function Missed({ plan }: { plan: WeekPlan }) {
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const texts = new Set(
    (s.problems[plan.id] ?? [])
      .filter((p) => p.severity === 'error' && MISSES.includes(p.code))
      .filter((p) => (p.date ?? addDays(plan.weekStart, 6)) >= today)
      .map((p) => problemText(p, s)),
  );
  if (texts.size === 0) return null;
  return (
    <Card title={t('ui.status.broken')}>
      {[...texts].map((text) => (
        <p key={text}>{text}</p>
      ))}
    </Card>
  );
}
