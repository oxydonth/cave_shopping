import type { ReactNode } from 'react';
import styles from './base.module.css';

/** A short word beside a dish or a list line. The tone never says anything by itself. */
export function Badge({ tone, children }: { tone?: 'good' | 'warn' | 'bad'; children: ReactNode }) {
  return <span className={`${styles.badge} ${tone ? styles[tone] : ''}`}>{children}</span>;
}
