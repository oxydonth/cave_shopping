import { t } from '../../i18n/index.ts';
import styles from './settings.module.css';

/** The unit after a number field, never broken over two lines. */
export function Unit({ of }: { of: 'kcal' | 'gram' }) {
  return <span className={styles.unit}>{t(`ui.settings.${of}`)}</span>;
}
