// The date on a fresh pack, typed by hand: a mistyped year or month would keep meat for good, so
// an unlikely date is asked back and an impossible one is not taken.
import { useState } from 'react';
import type { DateStr, Ingredient } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Field } from '../base/index.ts';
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
  /** The date last sent off: what is wrong with it is said until another one is typed. */
  const [sent, setSent] = useState('');
  const verdict = date ? judgePackDate(ingredient, boughtOn, date) : 'ok';
  const said = sent === date ? verdict : 'ok';
  const question = said === 'early' || said === 'late';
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
        if (!date) return;
        // Asked back once: the same date sent again is taken.
        if (verdict === 'ok' || question) return onSave(date);
        setSent(date);
      }}
    >
      <Field
        type="date"
        label={t('stock.freeze.packDate')}
        value={date}
        onChange={setDate}
        error={said === 'refused' && <span role="alert">{t('stock.date.refused', words())}</span>}
      />
      {question && (
        <p role="status">{t(said === 'early' ? 'stock.date.early' : 'stock.date.late', words())}</p>
      )}
      <Button type="submit" disabled={!date || said === 'refused'}>
        {t(question ? 'stock.date.yes' : 'stock.freeze.saveDate')}
      </Button>
    </form>
  );
}
