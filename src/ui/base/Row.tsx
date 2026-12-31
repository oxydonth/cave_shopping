import type { ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './base.module.css';

export function Rows({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul className={styles.rows} aria-label={label}>
      {children}
    </ul>
  );
}

export interface RowContent {
  title: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  /** `<Badge>`s under the detail. */
  badges?: ReactNode;
  /** Separate controls after the row, such as "⋯": each a `<Button>` of its own. */
  end?: ReactNode;
}

function Content({ title, detail, value, badges }: RowContent) {
  return (
    <>
      <span className={styles.rowText}>
        <span className={styles.rowTitle}>{title}</span>
        {detail && <span className={styles.rowDetail}>{detail}</span>}
        {badges && <span>{badges}</span>}
      </span>
      {value !== undefined && <span className={styles.rowValue}>{value}</span>}
    </>
  );
}

/** A line of a list inside `<Rows>`: a button with `onClick`, a link with `to`, else plain. */
export function Row({ to, onClick, end, ...content }: RowContent & { to?: string; onClick?: () => void }) {
  return (
    <li className={styles.row}>
      {to ? (
        <Link className={styles.rowMain} to={to}>
          <Content {...content} />
        </Link>
      ) : onClick ? (
        <button type="button" className={styles.rowMain} onClick={onClick}>
          <Content {...content} />
        </button>
      ) : (
        <div className={styles.rowMain}>
          <Content {...content} />
        </div>
      )}
      {end}
    </li>
  );
}

/** A row that is ticked: the whole of it is the label of a real checkbox. */
export function CheckRow({
  checked,
  onChange,
  struck = checked,
  end,
  ...content
}: RowContent & { checked: boolean; onChange: (checked: boolean) => void; struck?: boolean }) {
  return (
    <li className={`${styles.row} ${struck ? styles.struck : ''}`}>
      <label className={styles.rowMain}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <Content {...content} />
      </label>
      {end}
    </li>
  );
}
