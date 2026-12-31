// The dish a person eats every day as breakfast, lunch or snack, with its servings.
import { useId, useState } from 'react';
import type { Person } from '../../domain/types.ts';
import { formatKcal, formatNumber } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import { Badge, Button, Row, Rows, SelectField, Sheet, Stepper } from '../base/index.ts';
import { dishId, fitFor, nutrition } from '../model/logic.ts';
import { dishTitle } from '../model/names.ts';
import { leftForOthers, USUAL_SLOTS, usualDish, type UsualSlot } from '../model/usual.ts';
import { useSnapshot } from '../port.ts';
import { NotSaved, useSave } from './save.tsx';
import styles from './settings.module.css';

function UsualSheet({
  person,
  name,
  slot,
  onClose,
}: {
  person: Person;
  name: string;
  slot: UsualSlot;
  onClose: () => void;
}) {
  const { recipes, ingredients } = useSnapshot((s) => s);
  const { save, failed } = useSave();
  const form = useId();
  const now = person.usual[slot];
  const [dish, setDish] = useState(now?.recipeId ?? '');
  const [servings, setServings] = useState(now?.servings ?? 1);

  // The newest version of each dish that this person may eat, plus the one chosen before.
  const newest = new Map([...recipes.values()].filter((r) => !r.retired).map((r) => [dishId(r), r]));
  const options = [...newest]
    .filter(
      ([id, r]) => id === now?.recipeId || (r.slots.includes(slot) && fitFor(r, person, ingredients).fits),
    )
    .map(([value, r]) => ({ value, label: dishTitle(r) }))
    .sort((a, b) => a.label.localeCompare(b.label, getLang()));
  const recipe = newest.get(dish);

  const submit = async () => {
    const usual = { ...person.usual };
    if (dish) usual[slot] = { recipeId: dish, servings };
    else delete usual[slot];
    const changed = dish !== (now?.recipeId ?? '') || (dish !== '' && servings !== now?.servings);
    if (!changed) return onClose();
    if (await save({ kind: 'savePerson', id: person.id, patch: { usual } }, { planning: true })) onClose();
  };

  return (
    <Sheet
      open
      title={t('ui.settings.usualOf', { slot: t(`ui.settings.slot.${slot}`), name })}
      onClose={onClose}
      footer={
        <Button variant="main" type="submit" form={form}>
          {t('ui.settings.save')}
        </Button>
      }
    >
      <form
        id={form}
        className={styles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <SelectField
          label={t('ui.settings.usualDish')}
          value={dish}
          onChange={setDish}
          options={[{ value: '', label: t('ui.settings.usualNone') }, ...options]}
        />
        {recipe && (
          <div>
            <Stepper
              label={t('ui.settings.usualServings')}
              value={servings}
              min={0.25}
              max={4}
              step={0.25}
              onChange={setServings}
            />
            <p className={styles.small}>{formatKcal(nutrition(recipe, servings / 2, ingredients).kcal)}</p>
          </div>
        )}
        <NotSaved failed={failed} />
      </form>
    </Sheet>
  );
}

export function UsualForm({ person, name }: { person: Person; name: string }) {
  const { recipes, ingredients } = useSnapshot((s) => s);
  const [open, setOpen] = useState<UsualSlot | null>(null);
  const left = Object.keys(person.usual).length ? leftForOthers(recipes, ingredients, person) : null;
  return (
    <div className={styles.stack}>
      <p>{t('ui.settings.usualText', { name })}</p>
      <Rows>
        {USUAL_SLOTS.map((slot) => {
          const usual = person.usual[slot];
          const found = usual && usualDish(recipes, ingredients, person, usual.recipeId);
          return (
            <Row
              key={slot}
              title={t(`ui.settings.slot.${slot}`)}
              detail={
                usual
                  ? `${found ? dishTitle(found.recipe) : t('ui.settings.dishGone')} · ${formatNumber(usual.servings)} ×`
                  : t('ui.settings.usualNone')
              }
              badges={usual && !found?.fits && <Badge tone="warn">{t('ui.settings.usualNoFit')}</Badge>}
              onClick={() => setOpen(slot)}
            />
          );
        })}
      </Rows>
      {left !== null && (
        <p className={styles.notice}>{t('ui.settings.usualLeft', { name, kcal: formatKcal(left) })}</p>
      )}
      {open && <UsualSheet person={person} name={name} slot={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
