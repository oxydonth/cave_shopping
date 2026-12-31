// The pots with their empty weight, which weighing subtracts.
import { useId, useState } from 'react';
import type { Pot } from '../../domain/types.ts';
import { formatWeight } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Field, NumberField, Row, Rows, Sheet } from '../base/index.ts';
import { newId, useSnapshot } from '../port.ts';
import { NotSaved, useSave } from './save.tsx';
import styles from './settings.module.css';
import { Unit } from './Unit.tsx';

function PotSheet({ pot, onClose }: { pot: Pot | null; onClose: () => void }) {
  const { save, failed } = useSave();
  const form = useId();
  const [name, setName] = useState(pot?.name ?? '');
  const [grams, setGrams] = useState<number | null>(pot?.emptyGrams ?? null);
  const [unread, setUnread] = useState(false);
  const [tried, setTried] = useState(false);
  const goodName = name.trim() !== '';
  const goodGrams = grams !== null && grams > 0;

  const submit = async () => {
    setTried(true);
    if (!goodName || !goodGrams) return;
    const patch = {
      ...(name.trim() !== pot?.name && { name: name.trim() }),
      ...(grams !== pot?.emptyGrams && { emptyGrams: grams }),
    };
    if (Object.keys(patch).length === 0) return onClose();
    if (await save({ kind: 'savePot', id: pot?.id ?? newId(), patch })) onClose();
  };
  const remove = async () => {
    const message = t('ui.settings.potRemoved', { name: pot!.name });
    if (await save({ kind: 'deletePot', id: pot!.id }, { message })) onClose();
  };

  return (
    <Sheet
      open
      title={pot ? <bdi dir="auto">{pot.name}</bdi> : t('ui.settings.potNew')}
      onClose={onClose}
      footer={
        <>
          <Button variant="main" type="submit" form={form}>
            {t('ui.settings.save')}
          </Button>
          {pot && (
            <Button variant="danger" onClick={() => void remove()}>
              {t('ui.settings.potRemove')}
            </Button>
          )}
        </>
      }
    >
      <form
        id={form}
        noValidate
        className={styles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Field
          label={t('ui.settings.potName')}
          hint={t('ui.settings.potNameHint')}
          value={name}
          onChange={setName}
          autoComplete="off"
          dir="auto"
          error={tried && !goodName ? t('ui.settings.nameMissing') : undefined}
        />
        <NumberField
          label={t('ui.settings.potWeight')}
          hint={t('ui.settings.potWeightHint')}
          suffix={<Unit of="gram" />}
          autoComplete="off"
          value={grams}
          onChange={setGrams}
          onUnread={setUnread}
          error={tried && !unread && !goodGrams ? t('ui.settings.potWeightMissing') : undefined}
        />
        <NotSaved failed={failed} />
      </form>
    </Sheet>
  );
}

export function Pots() {
  const pots = useSnapshot((s) => [...s.pots].sort((a, b) => a.name.localeCompare(b.name)));
  const [open, setOpen] = useState<Pot | 'new' | null>(null);
  return (
    <div className={styles.stack}>
      <p>{t('ui.settings.potsText')}</p>
      {pots.length > 0 && (
        <Rows label={t('ui.settings.pots')}>
          {pots.map((pot) => (
            <Row
              key={pot.id}
              title={<bdi dir="auto">{pot.name}</bdi>}
              value={formatWeight(pot.emptyGrams)}
              onClick={() => setOpen(pot)}
            />
          ))}
        </Rows>
      )}
      <Button onClick={() => setOpen('new')}>{t('ui.settings.potAdd')}</Button>
      {open && <PotSheet pot={open === 'new' ? null : open} onClose={() => setOpen(null)} />}
    </div>
  );
}
