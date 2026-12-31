// "Update this week?" after a change of rules, food choices or settings (steps 2a, 2b, 2g):
// the planned dishes that no longer fit, each with its way out. Nothing changes by itself.
import { t } from '../../i18n/index.ts';
import { LinkButton, Sheet } from '../base/index.ts';
import { useAffected } from '../model/affected.ts';
import { AffectedDishes } from './NotFor.tsx';

export function ThisWeekSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const affected = useAffected();
  return (
    <Sheet
      open={open}
      title={t('ui.foods.thisWeek')}
      onClose={onClose}
      footer={<LinkButton to="/week">{t('ui.foods.toWeek')}</LinkButton>}
    >
      <p>{t(affected.length ? 'ui.foods.thisWeekSome' : 'ui.foods.thisWeekNone')}</p>
      {affected.length > 0 && <AffectedDishes affected={affected} />}
    </Sheet>
  );
}
