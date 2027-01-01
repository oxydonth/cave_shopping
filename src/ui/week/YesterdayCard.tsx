// "Yesterday as planned?": one tap marks all past dishes as cooked on their days.
import { useRef, useState } from 'react';
import type { CookLog, WeekPlan } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Card, DishName, Rows, Sheet, showBar } from '../base/index.ts';
import { NotFor } from '../foods/index.ts';
import { useAffected } from '../model/affected.ts';
import { cookUses } from '../model/inventory.ts';
import { addDays } from '../model/logic.ts';
import { unmarked, type Unmarked } from '../model/unmarked.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { save } from './savePlan.ts';
import styles from './week.module.css';

export function YesterdayCard({ onStore }: { onStore: () => void }) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const [listed, setListed] = useState(false);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  // A second tap while the first is being saved does nothing.
  const saving = useRef(false);
  const affected = useAffected(true);
  const open = unmarked(s, today);
  if (!open.length) return null;

  const mark = async (done: Unmarked[], not: Unmarked[]) => {
    if (saving.current) return;
    // As stored now, not as the card shows it: what the other phone marked first stays.
    const now = port.getSnapshot();
    const newest = unmarked(now, today);
    const still = (list: Unmarked[]) => newest.filter((u) => list.some((o) => o.batch.id === u.batch.id));
    const [eaten, left] = [still(done), still(not)];
    const late = eaten.length + left.length < done.length + not.length;
    const said = t(late ? 'ui.week.markedThere' : 'ui.week.marked');
    // The person is told: show what it is about.
    onStore();
    if (!eaten.length && !left.length) {
      showBar({ message: said });
      return setListed(false);
    }
    saving.current = true;
    // One plan of all of them, so that food is taken once, in the order of the days.
    const plans = [...new Set([...eaten, ...left].map((u) => u.plan))];
    const all: WeekPlan = {
      ...plans[0]!,
      batches: plans.flatMap((p) => p.batches),
      meals: plans.flatMap((p) => p.meals),
      guests: plans.flatMap((p) => p.guests),
    };
    const ids = eaten.map((u) => u.batch.id);
    const { stock, recipes, ingredients, lots } = now;
    const batches = cookUses(all, ids, [], stock, recipes, ingredients, today, { lots });
    const logs: CookLog[] = eaten.map(({ batch }) => ({
      batchId: batch.id,
      group: null,
      cookedOn: batch.cookDate,
      netGrams: null,
      potId: null,
    }));
    const skip = left.flatMap((u) => u.past.map((meal) => ({ planId: u.plan.id, meal })));
    // Stored with "cooked": what was taken from the fridge is what each pot says it holds.
    const swaps = Object.fromEntries(eaten.map(({ batch }) => [batch.id, batch.swaps ?? {}]));
    const ok = await save(port, { kind: 'cookBatch', batches, logs, skip, swaps }, said);
    saving.current = false;
    // Kept open if it failed, with what was ticked.
    if (ok) setListed(false);
  };

  const first = open[0]!.batch.cookDate;
  const title =
    first < addDays(today, -1)
      ? t('ui.week.since', { day: formatDate(first, 'weekday') })
      : t('ui.week.yesterday');
  return (
    <Card title={title}>
      {/* "As planned" includes who eats it. */}
      {open
        .filter(({ batch }) => affected.some((a) => a.batch.id === batch.id))
        .map(({ batch }) => (
          <p key={batch.id}>
            <DishName recipe={s.recipes.get(batch.recipeId)!} /> <NotFor batchId={batch.id} />
          </p>
        ))}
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
        <Rows>
          {open.map(({ batch }) => (
            <li key={batch.id}>
              <label className={styles.check}>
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
                  {formatDate(batch.cookDate, 'weekday')}:{' '}
                  <DishName recipe={s.recipes.get(batch.recipeId)!} />
                </span>
              </label>
            </li>
          ))}
        </Rows>
      </Sheet>
    </Card>
  );
}
