// "Eat out" in a day's header: a grid of meals and people, one tap on a cell does it (WP-6,
// "Eating out and skipping").
import { useState, type CSSProperties } from 'react';
import type { DateStr, Id, Slot } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Segments, Sheet } from '../base/index.ts';
import { isByPlanner, mealKey, SLOTS } from '../model/logic.ts';
import { personName } from '../model/names.ts';
import { planAt } from '../model/plans.ts';
import { prepareEatOut } from '../planner/client.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { eatOutNow, estimatesOf, type Request } from './meals.ts';
import styles from './eating-out.module.css';

const ROWS: { id: 'evening' | 'wholeDay' | Slot; slots: readonly Slot[] }[] = [
  { id: 'evening', slots: ['dinner'] },
  { id: 'wholeDay', slots: SLOTS },
  { id: 'lunch', slots: ['lunch'] },
  { id: 'breakfast', slots: ['breakfast'] },
  { id: 'snack', slots: ['snack'] },
];

const rowTitle = (id: (typeof ROWS)[number]['id']) =>
  id === 'evening' || id === 'wholeDay' ? t(`ui.eatingOut.${id}`) : t(`ui.week.${id}`);
/** In a label the evening is named by its meal. */
const mealWord = (id: (typeof ROWS)[number]['id']) => (id === 'evening' ? t('ui.week.dinner') : rowTitle(id));

export function EatOutButton({
  date,
  dayId,
  onMeal,
}: {
  date: DateStr;
  /** The day's heading, which tells the buttons of the days apart. */
  dayId: string;
  onMeal: (mealKey: string) => void;
}) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const [mode, setMode] = useState<Request['as'] | null>(null);
  const plan = planAt(s, date);
  const day = formatDate(date, 'weekday');
  const ids = s.profiles.map((p) => p.personId);
  const columns: { name: string; who: Id[] }[] = [
    ...ids.map((id) => ({ name: personName(s.profiles, id), who: [id] })),
    ...(ids.length > 1 ? [{ name: t('ui.eatingOut.both'), who: ids }] : []),
  ];

  /** The meals a cell is about: those planned, and those this person usually has. */
  const meals = (who: Id[], slots: readonly Slot[]) =>
    who.flatMap((personId) =>
      slots.flatMap((slot) => {
        const key = mealKey({ personId, date, slot });
        const meal = plan?.meals.find((m) => mealKey(m) === key);
        const usual = s.people.find((p) => p.id === personId)?.slotShares[slot];
        return meal || usual ? [{ key, slot, meal }] : [];
      }),
    );

  const tap = (who: Id[], slots: Slot[], as: Request['as']) => {
    setMode(null);
    if (!plan) return;
    const kcalAssumed = estimatesOf(plan, who, date, slots);
    void eatOutNow(port, today, { who, date, slots, as, kcalAssumed });
  };

  return (
    <>
      <Button
        className={styles.open}
        aria-describedby={dayId}
        onClick={() => {
          prepareEatOut();
          setMode('eatenOut');
        }}
      >
        {t('ui.eatingOut.button')}
      </Button>
      <Sheet open={mode !== null} title={t('ui.eatingOut.title', { day })} onClose={() => setMode(null)}>
        <Segments
          label={t('ui.eatingOut.what')}
          hideLabel
          options={[
            { value: 'eatenOut', label: t('ui.eatingOut.button') },
            { value: 'skipped', label: t('ui.eatingOut.skipRow') },
          ]}
          value={mode}
          onChange={setMode}
        />
        <div className={styles.frame}>
          {/* The roles, as the rows are laid out as grids, which some browsers no longer read as a table. */}
          <table
            role="table"
            aria-label={t('ui.eatingOut.title', { day })}
            className={styles.grid}
            style={{ '--columns': columns.length } as CSSProperties}
          >
            <thead role="rowgroup" className="hidden-label">
              <tr role="row">
                <th role="columnheader" scope="col">
                  {t('ui.eatingOut.meal')}
                </th>
                {columns.map((column) => (
                  <th role="columnheader" scope="col" key={column.who.join()}>
                    {column.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {ROWS.filter((row) => meals(ids, row.slots).length > 0).map((row) => (
                <tr role="row" key={row.id}>
                  <th role="rowheader" scope="row">
                    {rowTitle(row.id)}
                  </th>
                  {columns.map(({ name, who }) => {
                    const here = meals(who, row.slots);
                    // What the planner set while the shops are closed is not yet anybody's choice.
                    const set =
                      here.length > 0 &&
                      here.every(({ meal }) => meal && meal.kind !== 'batch' && !isByPlanner(meal));
                    const label = set ? 'cellSet' : mode === 'skipped' ? 'cellSkip' : 'cellOut';
                    return (
                      <td role="cell" key={who.join()}>
                        <Button
                          className={`${styles.cell} ${set ? styles.set : ''}`}
                          aria-label={t(`ui.eatingOut.${label}`, { meal: mealWord(row.id), name })}
                          disabled={here.length === 0}
                          onClick={() => {
                            if (!set) return tap(who, [...new Set(here.map((m) => m.slot))], mode!);
                            setMode(null);
                            onMeal(here[0]!.key);
                          }}
                        >
                          {set && <span aria-hidden="true">✓ </span>}
                          {name}
                        </Button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Sheet>
    </>
  );
}
