import type { ReactNode } from 'react';
import { t } from '../../i18n/index.ts';
import styles from './base.module.css';

/** Empty, waiting or failed: one sentence and the next action. `loading` only on the first load. */
export function StateView({
  text,
  action,
  loading,
}: {
  text?: ReactNode;
  action?: ReactNode;
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div aria-busy="true">
        <p className="hidden-label">{t('ui.common.loading')}</p>
        {[1, 2, 3].map((n) => (
          <div key={n} className={styles.placeholder} />
        ))}
      </div>
    );
  }
  return (
    <div className={styles.state}>
      <p>{text}</p>
      {action}
    </div>
  );
}
