// Example only (step 2e): the top of the week and list pages. Try `?scenario=twoPlans`.
// The label about the connection is not up there: coming and going, it would move every
// row. It stands above the buttons at the bottom.
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Card, SyncLabel } from '../base/index.ts';
import { newId, usePort, useSnapshot, useToday } from '../port.ts';

export function StatusArea() {
  const port = usePort();
  const sync = useSnapshot((s) => s.sync);
  const stale = useSnapshot((s) => s.listOutOfDate);
  return (
    <>
      {stale && <p role="status">{t('ui.status.listOutOfDate')}</p>}
      {sync.planConflicts.map((conflict) => (
        <Card
          key={conflict.weekStart}
          title={t('ui.status.twoPlans', { day: formatDate(conflict.weekStart, 'day') })}
        >
          {conflict.planIds.map((planId, index) => (
            <Button
              key={planId}
              onClick={() => void port.dispatch({ opId: newId(), kind: 'choosePlan', planId })}
            >
              {t('ui.status.use')} · {t('ui.status.plan', { number: index + 1 })}
            </Button>
          ))}
        </Card>
      ))}
    </>
  );
}

/** For the `actions` of a page. */
export function SyncStatus() {
  const today = useToday();
  const sync = useSnapshot((s) => s.sync);
  return <SyncLabel sync={sync} today={today} />;
}
