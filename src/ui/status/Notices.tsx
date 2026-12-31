// What the home server reports about itself (WP-16, section 7): one quiet card each, on
// both phones, until it is gone.
import { formatDate } from '../../i18n/format.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import { todayBerlin } from '../../app/today.ts';
import { Card } from '../base/index.ts';
import { useSnapshot } from '../port.ts';

const KNOWN = [
  'backupCloudOld',
  'backupStickOld',
  'restoreTestOld',
  'dataShrunk',
  'spaceLow',
  'updateOld',
  'certificateOld',
  'statusOld',
];
/** What the household itself can do; all others are for whoever runs the server. */
const OWN = ['backupStickOld', 'dataShrunk'];

export function Notices() {
  const notices = useSnapshot((s) => s.sync.notices);
  return notices.map(({ code, since }) => {
    const date = formatDate(todayBerlin(new Date(since)), 'day');
    const known = KNOWN.includes(code);
    return (
      <Card key={code} title={t('ui.status.notice')}>
        <p>{t((known ? `ui.status.notice.${code}` : 'ui.status.notice.other') as MessageKey, { date })}</p>
        <p>{t((OWN.includes(code) ? `ui.status.do.${code}` : 'ui.status.do') as MessageKey)}</p>
      </Card>
    );
  });
}
