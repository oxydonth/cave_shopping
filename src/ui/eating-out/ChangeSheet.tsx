// "Change" on the bar: every answer of `eatOut` in its order, with what it does, and the estimate.
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Badge, Button, Sheet } from '../base/index.ts';
import { mealKey } from '../model/logic.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { Effects } from './Effects.tsx';
import { Estimate } from './Estimate.tsx';
import {
  changeChoice,
  isCurrent,
  setChanging,
  useChanging,
  useLastMealOut,
  useRenewed,
  type Done,
} from './meals.ts';
import { told } from './told.ts';
import styles from './eating-out.module.css';

/** Once around the app: the bar that opens the sheet shows on any page. */
export function EatOutHost() {
  const changing = useChanging();
  const done = useLastMealOut();
  return changing && done ? <ChangeSheet done={done} /> : null;
}

function ChangeSheet({ done }: { done: Done }) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  useRenewed(port, today, s, done);
  const { date, who, slots, as, kcalAssumed } = done.request;
  const close = () => setChanging(false);
  const pick = (choice: Parameters<typeof changeChoice>[3]) => {
    close();
    void changeChoice(port, today, done, choice);
  };
  const meals = who.flatMap((personId) =>
    done.options[done.chosen]!.plan.meals.filter(
      (m) => m.personId === personId && m.date === date && slots.includes(m.slot) && m.kind === 'eatenOut',
    ),
  );
  return (
    <Sheet
      open
      title={t(as === 'eatenOut' ? 'ui.eatingOut.changeTitle' : 'ui.eatingOut.skipTitle', {
        day: formatDate(date, 'weekday'),
      })}
      onClose={close}
    >
      {isCurrent(s, done) ? (
        <>
          <ul className={styles.ways} aria-label={t('ui.eatingOut.choices')}>
            {done.options.map((option, at) => {
              const chosen = at === done.chosen;
              return (
                <li key={option.move ?? ''}>
                  <Button
                    className={styles.way}
                    aria-pressed={chosen}
                    onClick={() => (chosen ? close() : pick({ option: at }))}
                  >
                    <span className={styles.sentence}>
                      {chosen && <span aria-hidden="true">✓ </span>}
                      {told(s, done, option)}
                    </span>
                    <Effects done={done} option={option} />
                    {chosen && <Badge>{t('ui.eatingOut.now')}</Badge>}
                  </Button>
                </li>
              );
            })}
          </ul>
          {meals.length > 0 && (
            <Estimate
              key={meals.map(mealKey).join()}
              meals={meals}
              current={kcalAssumed}
              onPick={(next) => pick({ kcalAssumed: next })}
            />
          )}
        </>
      ) : (
        <p>{t('ui.eatingOut.changedSince')}</p>
      )}
    </Sheet>
  );
}
