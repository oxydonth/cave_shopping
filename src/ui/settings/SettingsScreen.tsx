// All settings on one page: people, household, data. Each row shows what is set.
import { useState } from 'react';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { attribution } from '../../data/ingredients/attribution.ts';
import { formatDate, formatTime } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { Button, LinkButton, Row, Rows, Screen, SyncLabel } from '../base/index.ts';
import { START_PATH } from '../paths.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { meFirst } from './meFirst.ts';
import { freezerText } from './FreezerForm.tsx';
import { accountPath, householdPath, personPath } from './paths.ts';
import { NotSaved, ThisWeek } from './save.tsx';
import { saveFile } from './saveFile.ts';
import styles from './settings.module.css';
import { regionName, weekdayName } from './ShoppingForm.tsx';

function LastSync() {
  const { sync } = useSnapshot((s) => s);
  const today = useToday();
  const day = sync.lastSync?.slice(0, 10);
  return (
    <>
      <p>
        {sync.lastSync
          ? t('ui.settings.lastSync', {
              day: day === today ? t('ui.common.today') : formatDate(day!, 'day'),
              time: formatTime(sync.lastSync),
            })
          : t('ui.settings.neverSynced')}
        {sync.server === 'ok' && sync.unsent > 0 && ` · ${tn('ui.common.waiting', sync.unsent)}`}
      </p>
      <SyncLabel sync={sync} today={today} />
      {sync.account === 'signInAgain' && (
        <LinkButton to={START_PATH}>{t('ui.settings.signInAgain')}</LinkButton>
      )}
    </>
  );
}

export function SettingsScreen() {
  const port = usePort();
  const s = useSnapshot((snapshot) => snapshot);
  const [exportFailed, setExportFailed] = useState(false);
  const { settings } = s;
  const limits = Object.keys(settings.timeLimits).length;

  const exportAll = async () => {
    try {
      await saveFile(await port.exportAll());
      setExportFailed(false);
    } catch {
      setExportFailed(true);
    }
  };

  return (
    <Screen title={t('ui.settings')}>
      <section className={styles.section}>
        <h2>{t('ui.settings.people')}</h2>
        <Rows>
          {meFirst(s).map(({ person, name }) => (
            <Row
              key={person.id}
              title={<bdi dir="auto">{name}</bdi>}
              detail={person.id === s.me ? t('ui.settings.personYou') : t('ui.settings.personOther')}
              to={personPath(person.id)}
            />
          ))}
        </Rows>
      </section>

      <section className={styles.section}>
        <h2>{t('ui.settings.household')}</h2>
        <Rows>
          <Row
            title={t('ui.settings.shopping')}
            detail={`${weekdayName(settings.shoppingWeekday)} · ${
              settings.holidayRegion ? regionName(settings.holidayRegion) : t('ui.settings.regionNoneShort')
            }`}
            to={householdPath('shopping')}
          />
          <Row
            title={t('ui.settings.times')}
            detail={limits ? tn('ui.settings.timesDays', limits) : t('ui.settings.timesAny')}
            to={householdPath('times')}
          />
          <Row
            title={t('ui.settings.freezer')}
            detail={freezerText(settings.freezerGrams)}
            to={householdPath('freezer')}
          />
          <Row
            title={t('ui.settings.pots')}
            detail={s.pots.length ? s.pots.map((p) => p.name).join(', ') : t('ui.settings.potsNone')}
            to={householdPath('pots')}
          />
        </Rows>
      </section>

      <SlotPanels place="SettingsSection" props={{}} />

      <section className={styles.section}>
        <h2>{t('ui.settings.data')}</h2>
        <LastSync />
        <Rows>
          <Row title={t('ui.settings.password')} to={accountPath('password')} />
          <Row title={t('ui.settings.signOut')} to={accountPath('sign-out')} />
        </Rows>
        <Button onClick={() => void exportAll()}>{t('ui.settings.export')}</Button>
        <p className={styles.small}>{t('ui.settings.exportText')}</p>
        <NotSaved failed={exportFailed} />
        <Rows>
          <Row title={t('ui.settings.delete')} to={accountPath('delete')} />
        </Rows>
      </section>

      <section className={styles.section}>
        <h2>{t('ui.settings.about')}</h2>
        <p className={styles.small}>{t('ui.settings.version', { version: __APP_VERSION__ })}</p>
        <p className={styles.small}>{t('ui.settings.noAdvice')}</p>
        <p className={styles.small}>{attribution}</p>
      </section>
      <ThisWeek />
    </Screen>
  );
}
