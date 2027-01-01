// "Freeze today: mince 400 g, for Saturday": on the week and above the list, every day
// until it is tapped (WP-11).
import { useId, useRef, useState } from 'react';
import { formatDate, formatWeight } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Card, Field, showBar } from '../base/index.ts';
import { diffDays } from '../model/logic.ts';
import { newId, usePort, useSnapshot, useSnapshotIfAny, useToday } from '../port.ts';
import { foodName, inSentence } from '../week/names.ts';
import { freezeLines, storeLine, type Line, type LineKind } from './freezing.ts';
import styles from './freeze.module.css';

const BUTTON = {
  freeze: ['stock.freeze.frozen', 'stock.freeze.frozenBar'],
  spare: ['stock.freeze.frozen', 'stock.freeze.frozenBar'],
  thaw: ['stock.freeze.thawed', 'stock.freeze.thawedBar'],
  past: ['stock.freeze.threw', 'stock.freeze.threwBar'],
} as const;
const hasButton = (kind: LineKind): kind is keyof typeof BUTTON => kind in BUTTON;
const keyOf = ({ kind, ingredientId, past }: Line) =>
  [kind, ingredientId, past?.pack, past?.until].filter(Boolean).join('-');

export const useHasFreezeLines = (): boolean => {
  const today = useToday();
  return useSnapshotIfAny((s) => freezeLines(s, today).length > 0) ?? false;
};

/** Above the list only once something was put away today: before that the rows are what counts. */
export const useFreezeAfterShopping = (): boolean => {
  const today = useToday();
  const bought = useSnapshotIfAny((s) => s.list.some((row) => row.finished?.on === today)) ?? false;
  return useHasFreezeLines() && bought;
};

export function FreezeCard() {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const id = useId();
  // A second tap while the first is being saved does nothing.
  const saving = useRef(false);
  /** The line whose date is being typed. */
  const [asked, setAsked] = useState<string | null>(null);
  const [packDate, setPackDate] = useState('');
  const lines = freezeLines(s, today);
  if (!lines.length) return null;

  const tap = async (line: Line, kind: keyof typeof BUTTON, date?: string) => {
    if (saving.current) return;
    const change = storeLine(port.getSnapshot(), today, line, newId(), date);
    if (typeof change === 'string') {
      return showBar({ message: t(change === 'gone' ? 'stock.freeze.gone' : 'stock.freeze.failed') });
    }
    saving.current = true;
    try {
      await port.dispatch(change);
      setAsked(null);
      showBar({ message: t(date ? 'stock.freeze.dateBar' : BUTTON[kind][1]), undo: change.opId });
    } catch {
      showBar({ message: t('stock.freeze.failed') });
    }
    saving.current = false;
  };

  /** A weekday says which day only within a week. */
  const dayName = (date: string) => formatDate(date, Math.abs(diffDays(date, today)) < 7 ? 'weekday' : 'day');

  const text = (line: Line) => {
    const name = foodName(s.ingredients, line.ingredientId);
    // What is past its date starts the sentence.
    const food = line.kind === 'past' ? name : inSentence(name);
    const what = `${food}, ${formatWeight(Math.round(line.grams))}`;
    const day = line.day === undefined ? '' : formatDate(line.day, 'weekday');
    if (line.kind === 'past') {
      const { by, since, until } = line.past!;
      return t(`stock.past.${by}`, { what, since: dayName(since), until: dayName(until) });
    }
    switch (line.kind) {
      case 'freeze':
        return t(line.lastDay ? 'stock.freeze.lastFor' : 'stock.freeze.today', { what, day });
      case 'spare':
        return t('stock.freeze.last', { what });
      default:
        return t(`stock.freeze.${line.kind}`, { what, day });
    }
  };

  return (
    <Card>
      <ul className={styles.lines}>
        {lines.map((line) => {
          const key = keyOf(line);
          const { kind } = line;
          // Only where the printed date can give more or less time than we reckoned.
          const dated = line.past?.by === 'bought' || line.past?.by === 'pack';
          return (
            <li key={key}>
              <p id={`${id}-${key}`}>{text(line)}</p>
              {hasButton(kind) && (
                <div className={styles.actions}>
                  <Button aria-describedby={`${id}-${key}`} onClick={() => void tap(line, kind)}>
                    {t(BUTTON[kind][0])}
                  </Button>
                  {dated && (
                    <Button
                      aria-describedby={`${id}-${key}`}
                      aria-expanded={asked === key}
                      onClick={() => {
                        setAsked(asked === key ? null : key);
                        setPackDate('');
                      }}
                    >
                      {t('stock.freeze.wrongDate')}
                    </Button>
                  )}
                </div>
              )}
              {dated && asked === key && hasButton(kind) && (
                <form
                  className={styles.date}
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (packDate) void tap(line, kind, packDate);
                  }}
                >
                  <Field
                    type="date"
                    label={t('stock.freeze.packDate')}
                    value={packDate}
                    onChange={setPackDate}
                  />
                  <Button type="submit" disabled={!packDate}>
                    {t('stock.freeze.saveDate')}
                  </Button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
