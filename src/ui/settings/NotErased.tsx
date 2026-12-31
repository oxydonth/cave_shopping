import { t } from '../../i18n/index.ts';
import styles from './settings.module.css';

/** Signing out or deleting broke off here: what was entered is still on the phone. */
export function NotErased() {
  return (
    <div role="alert" className={styles.pair}>
      <p className={styles.error}>{t('ui.settings.notErased')}</p>
      <p>{t('ui.settings.notErasedHelp')}</p>
    </div>
  );
}
