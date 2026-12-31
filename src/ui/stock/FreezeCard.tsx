// "Freeze today: mince 400 g, for Saturday": on the week and above the list, every day
// until it is tapped (WP-11).
import { useId, useRef } from 'react';
import { formatDate, formatWeight } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Card, showBar } from '../base/index.ts';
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
  const lines = freezeLines(s, today);
  if (!lines.length) return null;

  const tap = async (kind: keyof typeof BUTTON, ingredientId: string) => {
    if (saving.current) return;
    const change = storeLine(port.getSnapshot(), today, { kind, ingredientId }, newId());
    if (typeof change === 'string') {
      return showBar({ message: t(change === 'gone' ? 'stock.freeze.gone' : 'stock.freeze.failed') });
    }
    saving.current = true;
    try {
      await port.dispatch(change);
      showBar({ message: t(BUTTON[kind][1]), undo: change.opId });
    } catch {
      showBar({ message: t('stock.freeze.failed') });
    }
    saving.current = false;
  };

  const text = (line: Line) => {
    const food = inSentence(foodName(s.ingredients, line.ingredientId));
    const what = `${food}, ${formatWeight(Math.round(line.grams))}`;
    const day = line.day === undefined ? '' : formatDate(line.day, 'weekday');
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
          const key = `${line.kind}-${line.ingredientId}`;
          const { kind, ingredientId } = line;
          return (
            <li key={key}>
              <p id={`${id}-${key}`}>{text(line)}</p>
              {hasButton(kind) && (
                <Button aria-describedby={`${id}-${key}`} onClick={() => void tap(kind, ingredientId)}>
                  {t(BUTTON[kind][0])}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
