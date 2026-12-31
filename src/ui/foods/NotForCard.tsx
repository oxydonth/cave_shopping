import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { Button, Card } from '../base/index.ts';
import { useAffected } from '../model/affected.ts';
import { AffectedDishes } from './NotFor.tsx';

/** On top of a week with dishes that somebody must not eat. */
export function NotForCard({ planId, onBuild }: { planId: Id; onBuild: () => void }) {
  const affected = useAffected().filter((a) => a.planId === planId);
  if (affected.length === 0) return null;
  return (
    <Card title={t('ui.foods.affected')}>
      {/* First: the list can be longer than the screen. */}
      {affected.some((a) => !a.batch.cooked) && (
        <Button onClick={onBuild}>{t('ui.foods.affectedBuild')}</Button>
      )}
      <AffectedDishes affected={affected} />
    </Card>
  );
}
