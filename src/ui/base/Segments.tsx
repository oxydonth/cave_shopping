import { useId, type ReactNode } from 'react';
import styles from './base.module.css';

/** One of a few: real radio buttons, so arrow keys work. */
export function Segments<T extends string>({
  label,
  hideLabel,
  options,
  value,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  options: readonly { value: T; label: ReactNode }[];
  /** `null`: nothing chosen yet. */
  value: T | null;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className={styles.segments}>
      <legend className={hideLabel ? 'hidden-label' : undefined}>{label}</legend>
      <div className={styles.segmentList}>
        {options.map((o) => (
          <label key={o.value} className={styles.segment}>
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
