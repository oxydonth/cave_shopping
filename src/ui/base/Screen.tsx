import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { t } from '../../i18n/index.ts';
import { BarOutlet } from './BarOutlet.tsx';
import styles from './base.module.css';

/** A page: title, content, and the main button above the tabs. Exactly one per route. */
export function Screen({
  title,
  back,
  end,
  actions,
  children,
}: {
  title: ReactNode;
  /** Path of the page before; absent on tab pages. */
  back?: string;
  end?: ReactNode;
  /** The main button (at most one), with others beside it if needed. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // The shell's <main> scrolls and stays: a new page starts at its top.
  useEffect(() => {
    const main = ref.current?.closest('main');
    if (main) main.scrollTop = 0;
  }, []);
  return (
    <div ref={ref} className={styles.screen}>
      <header className={styles.header}>
        {back && (
          <Link className={`${styles.button} ${styles.quiet}`} to={back}>
            {t('ui.common.back')}
          </Link>
        )}
        <h1>{title}</h1>
        {end}
      </header>
      {children}
      <div className={styles.footer}>
        <BarOutlet />
        {actions}
      </div>
    </div>
  );
}
