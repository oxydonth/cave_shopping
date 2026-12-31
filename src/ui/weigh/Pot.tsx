// One thing on the scale: which pot, what the scale reads, and what that means.
import { useState } from 'react';
import type { Id, Pot } from '../../domain/types.ts';
import { formatWeight } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Field, NumberField, SelectField, showBar } from '../base/index.ts';
import { unlikelyWeight } from '../model/recipeView.ts';
import { newId, usePort } from '../port.ts';
import type { PotDraft, PotProblem } from '../recipe/index.ts';
import styles from './weigh.module.css';

const NEW = 'new';

function NewPot({ onAdded }: { onAdded: (id: Id) => void }) {
  const port = usePort();
  const [name, setName] = useState('');
  const [emptyGrams, setEmpty] = useState<number | null>(null);
  const add = async () => {
    const id = newId();
    const opId = newId();
    await port.dispatch({ opId, kind: 'savePot', id, patch: { name: name.trim(), emptyGrams: emptyGrams! } });
    showBar({ message: t('ui.weigh.potAdded'), undo: opId });
    onAdded(id);
  };
  return (
    <div className={styles.newPot}>
      <Field label={t('ui.weigh.potName')} value={name} onChange={setName} autoComplete="off" />
      <NumberField
        label={t('ui.weigh.potEmpty')}
        value={emptyGrams}
        onChange={setEmpty}
        suffix={t('ui.weigh.grams')}
      />
      <Button disabled={!name.trim() || !emptyGrams || emptyGrams <= 0} onClick={() => void add()}>
        {t('ui.weigh.addPot')}
      </Button>
    </div>
  );
}

export function PotFields({
  title,
  pots,
  draft,
  onChange,
  net,
  problem,
  rawGrams,
}: {
  /** Absent for a dish with one pot. */
  title?: string;
  pots: readonly Pot[];
  draft: PotDraft;
  onChange: (draft: PotDraft) => void;
  /** Food in the pot; `null` while pot or reading are missing. */
  net: number | null;
  problem: PotProblem | null;
  rawGrams: number;
}) {
  const [adding, setAdding] = useState(false);
  const pot = pots.find((p) => p.id === draft.potId);
  const fresh = adding || pots.length === 0;
  const options = [
    { value: '', label: t('ui.weigh.choosePot') },
    ...pots.map((p) => ({ value: p.id, label: p.name })),
    { value: NEW, label: t('ui.weigh.newPot') },
  ];
  return (
    <fieldset className={styles.pot}>
      <legend className={title ? undefined : 'hidden-label'}>{title ?? t('ui.weigh.pot')}</legend>
      {pots.length > 0 && (
        <SelectField
          label={t('ui.weigh.pot')}
          value={fresh ? NEW : (pot?.id ?? '')}
          options={options}
          onChange={(value) => {
            setAdding(value === NEW);
            // While a new pot is typed in, the one before does not count.
            onChange({ ...draft, potId: value === NEW ? null : value || null });
          }}
        />
      )}
      {fresh && (
        <NewPot
          onAdded={(id) => {
            setAdding(false);
            onChange({ ...draft, potId: id });
          }}
        />
      )}
      {/* Not a NumberField: the text itself is kept, so nothing typed gets lost. */}
      <Field
        label={t('ui.weigh.reading')}
        value={draft.reading}
        onChange={(reading) => onChange({ ...draft, reading })}
        suffix={t('ui.weigh.grams')}
        inputMode="decimal"
        enterKeyHint="done"
        autoComplete="off"
        error={
          problem === 'wrong'
            ? t('ui.common.notNumber')
            : problem === 'tooLittle'
              ? t('ui.weigh.tooLittle', { weight: formatWeight(pot?.emptyGrams ?? 0) })
              : undefined
        }
      />
      <div role="status" className={styles.note}>
        {pot && (
          <p className={styles.quiet}>{t('ui.weigh.empty', { weight: formatWeight(pot.emptyGrams) })}</p>
        )}
        {problem === 'noPot' && <p>{t('ui.weigh.potFirst')}</p>}
        {net !== null && net > 0 && <p>{t('ui.weigh.food', { weight: formatWeight(net) })}</p>}
        {net !== null && net > 0 && unlikelyWeight(net, rawGrams) && (
          <p className={styles.warn}>
            {t('ui.weigh.rightPot', { net: formatWeight(net), raw: formatWeight(rawGrams) })}
          </p>
        )}
      </div>
    </fieldset>
  );
}
