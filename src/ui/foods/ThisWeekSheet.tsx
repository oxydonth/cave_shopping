// Step 2g owns this: the meals a change of food choices or settings affects ("This
// week" in WP-6). Steps 2a and 2b open it for "Update this week?". Stand-in: empty.
import { t } from '../../i18n/index.ts';
import { Sheet } from '../base/index.ts';

export function ThisWeekSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title={t('ui.foods.thisWeek')} onClose={onClose}>
      <p>{t('ui.foods.thisWeekNone')}</p>
    </Sheet>
  );
}
