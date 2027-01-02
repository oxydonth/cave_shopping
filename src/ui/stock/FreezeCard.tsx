// "Freeze today: mince 400 g, for Saturday": on the week and above the list, every day
// until it is tapped (WP-11).
import { useId, useRef, useState } from 'react';
import { formatDate, formatWeight } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Card, showBar } from '../base/index.ts';
import { diffDays } from '../model/logic.ts';
import { newId, usePort, useSnapshot, useSnapshotIfAny, useToday } from '../port.ts';
import { foodName, inSentence } from '../week/names.ts';
import { DateForm, dateWords } from './DateForm.tsx';
import { freezeLines, lineKey, storeLine, type Line, type LineKind } from './freezing.ts';
import { dateText, firstToEnd } from './rows.ts';
import styles from './freeze.module.css';

const BUTTON = {
  freeze: ['stock.freeze.frozen', 'stock.freeze.frozenBar'],
  spare: ['stock.freeze.frozen', 'stock.freeze.frozenBar'],
  thaw: ['stock.freeze.thawed', 'stock.freeze.thawedBar'],
  past: ['stock.freeze.threw', 'stock.freeze.threwBar'],
} as const;
const hasButton = (kind: LineKind): kind is keyof typeof BUTTON => kind in BUTTON;

export const useHasFreezeLines = (): boolean => {
  const today = useToday();
  return useSnapshotIfAny((s) => freezeLines(s, today).length > 0) ?? false;
};

/**
 * Above the list only once something was put away today: before that the rows are what counts.
 * The quiet lines stay on the week: they must not move a row while somebody ticks.
 */
export const useFreezeAfterShopping = (): boolean => {
  const today = useToday();
  const bought = useSnapshotIfAny((s) => s.list.some((row) => row.finished?.on === today)) ?? false;
  const urgent = useSnapshotIfAny((s) => freezeLines(s, today).some((l) => l.kind !== 'dated')) ?? false;
  return urgent && bought;
};

export const FreezeCard = () => <Lines quiet />;
export const ListFreezeCard = () => <Lines quiet={false} />;

function Lines({ quiet }: { quiet: boolean }) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const id = useId();
  // A second tap while the first is being saved does nothing.
  const saving = useRef(false);
  /** The line whose date is being typed. */
  const [asked, setAsked] = useState<string | null>(null);
  const lines = freezeLines(s, today).filter((l) => quiet || l.kind !== 'dated');
  if (!lines.length) return null;

  const tap = async (line: Line, date?: string) => {
    if (saving.current) return;
    const change = storeLine(port.getSnapshot(), today, line, newId(), date);
    if (typeof change === 'string') {
      return showBar({ message: t(change === 'gone' ? 'stock.freeze.gone' : 'stock.freeze.failed') });
    }
    saving.current = true;
    try {
      await port.dispatch(change);
      setAsked(null);
      // A typed date is said back as the row of that food now has it.
      const row = date
        ? firstToEnd(port.getSnapshot(), (id) => line.parts.some((part) => part.lotId === id))
        : undefined;
      const message = row
        ? t('stock.item.dateBar', { date: dateText(row, today, dateWords) })
        : t(!date && hasButton(line.kind) ? BUTTON[line.kind][1] : 'stock.freeze.dateBar');
      showBar({ message, undo: change.opId });
    } catch {
      showBar({ message: t('stock.freeze.failed') });
    }
    saving.current = false;
  };

  /** A weekday says which day only within a week. */
  const dayName = (date: string) => formatDate(date, Math.abs(diffDays(date, today)) < 7 ? 'weekday' : 'day');
  const withWeekday = (date: string, style: 'day' | 'long') =>
    `${formatDate(date, 'weekday')}, ${formatDate(date, style)}`;

  const text = (line: Line) => {
    const name = foodName(s.ingredients, line.ingredientId);
    // A line about a date starts with the food.
    const food = line.dates ? name : inSentence(name);
    const what = `${food}, ${formatWeight(Math.round(line.grams))}`;
    const day = line.day === undefined ? '' : formatDate(line.day, 'weekday');
    if (line.kind === 'dated') {
      return t('stock.freeze.dated', { what, day: withWeekday(line.dates!.until, 'day') });
    }
    if (line.kind === 'past') {
      const { by, since, until } = line.dates!;
      const several = by === 'bought' && new Set(line.parts.map((part) => part.pack)).size > 1;
      const said = { what, since: dayName(since), until: dayName(until) };
      // Only raw and thawed food has such a line, and neither is ever guessed, nor still frozen
      // at home (`onlyTaste`).
      const kind = by === 'guess' || by === 'freezer' ? 'bought' : by;
      return t(several ? 'stock.past.boughtPacks' : `stock.past.${kind}`, said);
    }
    switch (line.kind) {
      case 'freeze':
        return t(line.lastDay ? 'stock.freeze.lastFor' : 'stock.freeze.today', { what, day });
      case 'spare':
        return t(line.lastDay ? 'stock.freeze.last' : 'stock.freeze.spare', { what });
      default:
        return t(`stock.freeze.${line.kind}`, { what, day });
    }
  };

  return (
    <Card>
      <ul className={styles.lines}>
        {lines.map((line) => {
          const key = lineKey(line);
          const { kind, dates, ingredientId } = line;
          // Only where the printed date can give more or less time than we reckoned.
          const typed = kind === 'dated' || dates?.by === 'bought' || dates?.by === 'pack';
          const described = `${id}-${key}`;
          return (
            <li key={key} className={kind === 'dated' ? styles.quiet : undefined}>
              <p id={described}>{text(line)}</p>
              <div className={styles.actions}>
                {hasButton(kind) && (
                  <Button aria-describedby={described} onClick={() => void tap(line)}>
                    {t(BUTTON[kind][0])}
                  </Button>
                )}
                {typed && (
                  <Button
                    variant={kind === 'dated' ? 'quiet' : 'secondary'}
                    aria-describedby={described}
                    aria-expanded={asked === key}
                    onClick={() => setAsked(asked === key ? null : key)}
                  >
                    {t(kind === 'dated' ? 'stock.freeze.changeDate' : 'stock.freeze.wrongDate')}
                  </Button>
                )}
              </div>
              {typed && asked === key && (
                <DateForm
                  ingredient={s.ingredients.get(ingredientId)!}
                  boughtOn={dates!.boughtOn}
                  onSave={(date) => void tap(line, date)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
