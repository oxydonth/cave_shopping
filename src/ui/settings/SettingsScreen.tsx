// All settings on one page: people, household, data. Each row shows what is set.
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { attribution } from '../../data/ingredients/attribution.ts';
import { pricesAttribution } from '../../prices/open/attribution.ts';
import { t, tn } from '../../i18n/index.ts';
import { Button, Row, Rows, Screen } from '../base/index.ts';
import { useSnapshot } from '../port.ts';
import { SyncStatus } from '../status/index.ts';
import { LastSync } from '../status/LastSync.tsx';
import { meFirst } from './meFirst.ts';
import { freezerText } from './FreezerForm.tsx';
import { accountPath, householdPath, personPath } from './paths.ts';
import { ThisWeek } from './save.tsx';
import styles from './settings.module.css';
import { regionName, weekdayName } from './ShoppingForm.tsx';
import { useCopy } from './useCopy.ts';

export function SettingsScreen() {
  const s = useSnapshot((snapshot) => snapshot);
  const { copy, busy, failed } = useCopy();
  const { settings } = s;
  const limits = Object.keys(settings.timeLimits).length;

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
        {s.sync.server === 'ok' && s.sync.unsent > 0 && <p>{tn('ui.common.waiting', s.sync.unsent)}</p>}
        <SyncStatus from="settings" />
        <Rows>
          <Row title={t('ui.settings.password')} to={accountPath('password')} />
          <Row title={t('ui.settings.signOut')} to={accountPath('sign-out')} />
        </Rows>
        <Button disabled={busy} onClick={copy}>
          {t('ui.settings.export')}
        </Button>
        <p className={styles.small}>{t('ui.settings.exportText')}</p>
        {failed && (
          <p role="alert" className={styles.error}>
            {t('ui.settings.exportFailed')}
          </p>
        )}
        <Rows>
          <Row title={t('ui.settings.delete')} to={accountPath('delete')} />
        </Rows>
      </section>

      <section className={styles.section}>
        <h2>{t('ui.settings.about')}</h2>
        <p className={styles.small}>{t('ui.settings.version', { version: __APP_VERSION__ })}</p>
        <p className={styles.small}>{t('ui.settings.noAdvice')}</p>
        <p className={styles.small}>{attribution}</p>
        <p className={styles.small}>{pricesAttribution}</p>
      </section>
      <ThisWeek />
    </Screen>
  );
}
