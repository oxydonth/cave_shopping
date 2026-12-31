import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { ambiguity, formatForInput, parseNumber, type NumberKind } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button } from './Button.tsx';
import styles from './base.module.css';

type InputProps = Omit<ComponentProps<'input'>, 'onChange' | 'value' | 'id'>;

export function Field({
  label,
  value,
  onChange,
  hint,
  error,
  suffix,
  children,
  ...input
}: InputProps & {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: ReactNode;
  /** The unit after the number. */
  suffix?: ReactNode;
  children?: ReactNode;
}) {
  const id = useId();
  const note = hint || error ? `${id}-note` : undefined;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.inputLine}>
        <input
          {...input}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={note}
        />
        {suffix && <span>{suffix}</span>}
      </div>
      {note && (
        <span id={note} className={error ? styles.error : styles.hint}>
          {error || hint}
        </span>
      )}
      {children}
    </div>
  );
}

/** Reads numbers as WP14 does; "1.500" is asked about. `null` while empty or unclear. */
export function NumberField({
  value,
  onChange,
  kind = 'integer',
  onUnread,
  error,
  ...field
}: Omit<Parameters<typeof Field>[0], 'value' | 'onChange' | 'children' | 'inputMode'> & {
  value: number | null;
  onChange: (value: number | null) => void;
  kind?: NumberKind;
  /** Whether something is typed that is no clear number, for which `onChange` got `null` as well. */
  onUnread?: (unread: boolean) => void;
}) {
  const [text, setText] = useState(value === null ? '' : formatForInput(value));
  const [seen, setSeen] = useState(value);
  // A value set from outside replaces what was typed.
  if (value !== seen) {
    setSeen(value);
    if (value !== parseNumber(text, kind)) setText(value === null ? '' : formatForInput(value));
  }
  const readings = kind === 'decimal' ? ambiguity(text) : null;
  const type = (next: string) => {
    setText(next);
    const read = parseNumber(next, kind);
    setSeen(read);
    onChange(read);
    onUnread?.(next.trim() !== '' && read === null);
  };
  const unread = text.trim() !== '' && !readings && parseNumber(text, kind) === null;
  return (
    <Field
      {...field}
      value={text}
      onChange={type}
      inputMode={kind === 'integer' ? 'numeric' : 'decimal'}
      error={error || (unread ? t('ui.common.notNumber') : undefined)}
    >
      {readings && (
        <div role="group" aria-label={t('ui.common.whichNumber')} className={styles.inputLine}>
          <span>{t('ui.common.whichNumber')}</span>
          {readings.map((reading) => (
            <Button key={reading} onClick={() => type(formatForInput(reading))}>
              {formatForInput(reading)}
            </Button>
          ))}
        </div>
      )}
    </Field>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
}) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
