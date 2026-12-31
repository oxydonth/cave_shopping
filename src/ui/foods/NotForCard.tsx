import type { ReactNode } from 'react';
import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { Card } from '../base/index.ts';
import { useAffected } from '../model/affected.ts';
import { AffectedDishes } from './NotFor.tsx';

/** On top of a week with dishes that somebody must not eat. `fix`: the button for all of them. */
export function NotForCard({ planId, fix }: { planId: Id; fix: ReactNode }) {
  const affected = useAffected().filter((a) => a.planId === planId);
  if (affected.length === 0) return null;
  return (
    <Card title={t('ui.foods.affected')}>
      {/* First: the list can be longer than the screen. */}
      {fix}
      <AffectedDishes affected={affected} />
    </Card>
  );
}
