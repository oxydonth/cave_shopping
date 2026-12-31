import { useState } from 'react';
import { formatDate, formatTime } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import type { SyncState } from '../contract.ts';
import { Button } from './Button.tsx';
import { Sheet } from './Sheet.tsx';
import styles from './base.module.css';

/** The quiet label about the connection. Never a warning colour, never in the way. */
export function SyncLabel({
  sync,
  today,
}: {
  sync: Pick<SyncState, 'server' | 'unsent' | 'lastSync'>;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const { server, unsent, lastSync } = sync;
  if (server === 'restored') return <p className={styles.sync}>{t('ui.common.restored')}</p>;
  if (server !== 'offline' && server !== 'unreachable') return null;

  const waiting = unsent > 0 ? ` · ${tn('ui.common.waiting', unsent)}` : '';
  if (server === 'offline') {
    return (
      <p className={styles.sync}>
        {t('ui.common.offline')}
        {waiting}
      </p>
    );
  }
  const day = lastSync?.slice(0, 10);
  return (
    <>
      <Button variant="quiet" className={styles.sync} onClick={() => setOpen(true)}>
        {t('ui.common.unreachable')}
        {waiting}
      </Button>
      <Sheet open={open} title={t('ui.common.unreachable')} onClose={() => setOpen(false)}>
        <p>{t('ui.common.unreachableText')}</p>
        {lastSync && (
          <p>
            {t('ui.common.lastContact', {
              day: day === today ? t('ui.common.today') : formatDate(day!, 'day'),
              time: formatTime(lastSync),
            })}
          </p>
        )}
        <p>{t('ui.common.unreachableHint')}</p>
      </Sheet>
    </>
  );
}
