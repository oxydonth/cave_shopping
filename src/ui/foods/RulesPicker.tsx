// "Allergies and rules" of one person, also for the first start (step 2a). Every
// tick is stored at once. Alcohol first asks about vinegar, which does not count as
// alcohol (WP-6, section 3); every way out of that question switches the rule on.
import { useState } from 'react';
import type { Avoid, Id, Label } from '../../domain/types.ts';
import { VINEGAR } from '../../data/ingredients/lists.ts';
import { t } from '../../i18n/index.ts';
import { Button, CheckRow, ProductName, Rows, Sheet } from '../base/index.ts';
import { newId, usePort, useSnapshot, type Change } from '../port.ts';
import { labelName, RULES } from './rules.ts';
import styles from './foods.module.css';

const DETAILS = new Set<Label>(['alcohol', 'fish', 'nuts', 'gluten', 'lactose']);
type Detailed = 'alcohol' | 'fish' | 'nuts' | 'gluten' | 'lactose';

const same = (a: Avoid['what'], b: Avoid['what']) => JSON.stringify(a) === JSON.stringify(b);

export function RulesPicker({
  personId,
  onSaved,
}: {
  personId: Id;
  /** After a tick was stored, with its undo step. */
  onSaved?: (opId: Id) => void;
}) {
  const port = usePort();
  const excluded = useSnapshot((s) => s.people.find((p) => p.id === personId)?.excludedLabels ?? []);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);

  const dispatch = async (change: Change) => {
    try {
      await port.dispatch(change);
    } catch {
      return setFailed(true);
    }
    setFailed(false);
    onSaved?.(change.opId);
  };
  const change = (label: Label, on: boolean) => {
    if (label === 'alcohol' && on) setAsking(true);
    else void dispatch({ opId: newId(), kind: 'setLabel', personId, label, on });
  };

  return (
    <>
      <p>{t('ui.foods.rules')}</p>
      {failed && (
        <p role="alert" className={styles.error}>
          {t('ui.foods.notSaved')}
        </p>
      )}
      <Rows label={t('ui.foods.rulesList')}>
        {RULES.map((label) => (
          <CheckRow
            key={label}
            title={labelName(label)}
            detail={DETAILS.has(label) && t(`ui.foods.labelDetail.${label as Detailed}`)}
            checked={excluded.includes(label)}
            struck={false}
            onChange={(on) => change(label, on)}
          />
        ))}
      </Rows>
      {asking && (
        <VinegarSheet
          personId={personId}
          onAnswer={(set) => {
            setAsking(false);
            void dispatch({ opId: newId(), kind: 'setAvoid', personId, set, clear: [], label: 'alcohol' });
          }}
        />
      )}
    </>
  );
}

function VinegarSheet({ personId, onAnswer }: { personId: Id; onAnswer: (set: Avoid[]) => void }) {
  const ingredients = useSnapshot((s) => s.ingredients);
  const avoids = useSnapshot((s) => s.people.find((p) => p.id === personId)?.avoids ?? []);
  const [ticked, setTicked] = useState<Avoid['what'][]>([]);
  // What is avoided already needs no question.
  const open = (whats: Avoid['what'][]) =>
    whats.filter((what) => !avoids.some((a) => a.when === 'always' && same(a.what, what)));
  const itself = open(VINEGAR.itself);
  const contains = open(VINEGAR.contains.map((ingredientId) => ({ ingredientId })));

  const row = (what: Avoid['what']) => {
    const id = 'family' in what ? what.family : what.ingredientId;
    const on = ticked.some((other) => same(other, what));
    return (
      <CheckRow
        key={id}
        title={<ProductName ingredient={ingredients.get(id)} text={id} translate />}
        checked={on}
        struck={false}
        onChange={(next) =>
          setTicked(next ? [...ticked, what] : ticked.filter((other) => !same(other, what)))
        }
      />
    );
  };

  return (
    <Sheet
      open
      title={t('ui.foods.vinegar')}
      onClose={() => onAnswer([])}
      footer={
        <div className={styles.equal}>
          <Button
            disabled={ticked.length === 0}
            onClick={() => onAnswer(ticked.map((what) => ({ what, when: 'always' })))}
          >
            {t('ui.foods.vinegarAvoid')}
          </Button>
          <Button onClick={() => onAnswer([])}>{t('ui.foods.vinegarKeep')}</Button>
        </div>
      }
    >
      <p>{t('ui.foods.vinegarText')}</p>
      {itself.length > 0 && <Rows>{itself.map(row)}</Rows>}
      {contains.length > 0 && (
        <>
          <p>{t('ui.foods.vinegarContains')}</p>
          <Rows>{contains.map(row)}</Rows>
        </>
      )}
    </Sheet>
  );
}
