// "Yesterday as planned?": one tap marks all past dishes as cooked on their days.
import { useState } from 'react';
import type { CookLog, WeekPlan } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Card, DishName, Sheet, showBar } from '../base/index.ts';
import { cookUses } from '../model/inventory.ts';
import { addDays } from '../model/logic.ts';
import { unmarked, type Unmarked } from '../model/unmarked.ts';
import { newId, usePort, useSnapshot, useToday } from '../port.ts';
import styles from './week.module.css';

export function YesterdayCard() {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const [listed, setListed] = useState(false);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const open = unmarked(s, today);
  if (!open.length) return null;

  const mark = async (done: Unmarked[], not: Unmarked[]) => {
    setListed(false);
    // One plan of all of them, so that food is taken once, in the order of the days.
    const plans = [...new Set(open.map((u) => u.plan))];
    const all: WeekPlan = {
      ...plans[0]!,
      batches: plans.flatMap((p) => p.batches),
      meals: plans.flatMap((p) => p.meals),
      guests: plans.flatMap((p) => p.guests),
    };
    const now = port.getSnapshot();
    const ids = done.map((u) => u.batch.id);
    const batches = cookUses(all, ids, [], now.stock, now.recipes, now.ingredients, today);
    const logs: CookLog[] = done.map(({ batch }) => ({
      batchId: batch.id,
      group: null,
      cookedOn: batch.cookDate,
      netGrams: null,
      potId: null,
    }));
    const opId = newId();
    await port.dispatch({ opId, kind: 'cookBatch', batches, logs, skip: not.flatMap((u) => u.past) });
    showBar({ message: t('ui.week.marked'), undo: opId });
  };

  const first = open[0]!.batch.cookDate;
  const title =
    first < addDays(today, -1)
      ? t('ui.week.since', { day: formatDate(first, 'weekday') })
      : t('ui.week.yesterday');
  return (
    <Card title={title}>
      <div className={styles.pair}>
        <Button onClick={() => void mark(open, [])}>{t('ui.week.yes')}</Button>
        <Button
          onClick={() => {
            setLeft(new Set());
            setListed(true);
          }}
        >
          {t('ui.week.notQuite')}
        </Button>
      </div>
      <Sheet
        open={listed}
        title={title}
        onClose={() => setListed(false)}
        footer={
          <Button
            variant="main"
            onClick={() =>
              void mark(
                open.filter((u) => !left.has(u.batch.id)),
                open.filter((u) => left.has(u.batch.id)),
              )
            }
          >
            {t('ui.week.save')}
          </Button>
        }
      >
        <p>{t('ui.week.whichEaten')}</p>
        {open.map(({ batch }) => (
          <label key={batch.id} className={styles.check}>
            <input
              type="checkbox"
              checked={!left.has(batch.id)}
              onChange={() => {
                const next = new Set(left);
                if (!next.delete(batch.id)) next.add(batch.id);
                setLeft(next);
              }}
            />
            <span>
              {formatDate(batch.cookDate, 'weekday')}: <DishName recipe={s.recipes.get(batch.recipeId)!} />
            </span>
          </label>
        ))}
      </Sheet>
    </Card>
  );
}
