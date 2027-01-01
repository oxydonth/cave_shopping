// The date on a fresh pack, typed by hand: a mistyped year or month would keep meat for good, so
// an unlikely date is asked back and an impossible one is not taken. The question must have been
// read: a double Enter or double tap on "Save date" answers nothing.
import { useEffect, useRef, useState } from 'react';
import type { DateStr, Ingredient } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Field } from '../base/index.ts';
import { TAP_MS } from '../base/tapGuard.ts';
import { judgePackDate } from '../model/inventory.ts';
import { diffDays } from '../model/logic.ts';
import styles from './freeze.module.css';

export function DateForm({
  ingredient,
  boughtOn,
  onSave,
}: {
  ingredient: Ingredient;
  boughtOn: DateStr;
  onSave: (date: DateStr) => void;
}) {
  const [date, setDate] = useState('');
  /** The date last sent off: what is wrong with it is said until it is changed. */
  const [sent, setSent] = useState<DateStr | null>(null);
  const question = useRef<HTMLParagraphElement>(null);
  /** Since when the question is on the screen. */
  const shown = useRef(Infinity);
  const verdict = date ? judgePackDate(ingredient, boughtOn, date) : 'ok';
  const said = sent === date ? verdict : 'ok';
  const asking = said === 'early' || said === 'late';
  useEffect(() => {
    if (!asking) return;
    // Not on "Yes": the next Enter must not answer.
    question.current?.focus();
    shown.current = Infinity;
    // From the second frame on it has been painted, however long that took.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => (shown.current = performance.now()));
    });
    return () => cancelAnimationFrame(frame);
  }, [asking]);
  const words = () => ({
    date: `${formatDate(date, 'weekday')}, ${formatDate(date, 'long')}`,
    count: diffDays(boughtOn, date),
  });
  return (
    <form
      className={styles.date}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        // Enter in the date field never answers the question.
        if (!date || asking) return;
        if (verdict === 'ok') return onSave(date);
        shown.current = Infinity;
        setSent(date);
      }}
    >
      <Field
        type="date"
        label={t('stock.freeze.packDate')}
        value={date}
        onChange={(value) => {
          setDate(value);
          setSent(null);
        }}
        error={said === 'refused' && <span role="alert">{t('stock.date.refused', words())}</span>}
      />
      {asking ? (
        <>
          <p ref={question} tabIndex={-1}>
            {t(said === 'early' ? 'stock.date.early' : 'stock.date.late', words())}
          </p>
          <Button
            key="yes"
            onClick={(event) => {
              // When the tap was made, not when a busy phone gets to it.
              const tapped = Math.min(event.timeStamp, performance.now());
              if (tapped - shown.current >= TAP_MS) onSave(date);
            }}
          >
            {t('stock.date.yes')}
          </Button>
        </>
      ) : (
        <Button key="save" type="submit" disabled={!date || said === 'refused'}>
          {t('stock.freeze.saveDate')}
        </Button>
      )}
    </form>
  );
}
