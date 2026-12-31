import { todayBerlin } from '../../app/today.ts';
import { formatDate, formatTime } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { useSnapshot, useToday } from '../port.ts';

export function LastSync() {
  const today = useToday();
  const lastSync = useSnapshot((s) => s.sync.lastSync);
  if (!lastSync) return <p>{t('ui.settings.neverSynced')}</p>;
  const day = todayBerlin(new Date(lastSync));
  const params = { day: day === today ? t('ui.common.today') : formatDate(day, 'day') };
  return <p>{t('ui.settings.lastSync', { ...params, time: formatTime(lastSync) })}</p>;
}
