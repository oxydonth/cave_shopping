// "How many calories a day?" for one person: a page of the first start and of the settings.
import { useEffect, useRef, useState } from 'react';
import type { Person } from '../../domain/types.ts';
import { formatKcal } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, NumberField } from '../base/index.ts';
import { lowTarget, sharesOf, targetFault } from './people.ts';
import type { Step } from './save.tsx';
import styles from './settings.module.css';
import { Unit } from './Unit.tsx';

export function TargetForm({
  id,
  person,
  onSave,
}: {
  /** For the button outside: `<Button type="submit" form={id}>`. */
  id: string;
  person: Person;
  /** `null`: nothing was changed. */
  onSave: (step: Step | null) => void;
}) {
  // `undefined`: not touched, so what the other phone sends is shown and never overwritten.
  const [kcal, setKcal] = useState<number | null>();
  const [protein, setProtein] = useState<number | null>();
  // Something is typed that is no number: the field says so, and nothing is saved.
  const [unread, setUnread] = useState({ kcal: false, protein: false });
  const [tried, setTried] = useState(false);
  const [left, setLeft] = useState(false);

  const notice = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState(0);
  // On a small phone the question may stand below what is in view.
  useEffect(() => {
    if (asked) notice.current?.scrollIntoView?.({ block: 'center' });
  }, [asked]);

  const next: Person = {
    ...person,
    dailyKcal: (kcal === undefined ? person.dailyKcal : kcal) ?? 0,
    proteinMinG: (protein === undefined ? person.proteinMinG : protein) ?? 0,
  };
  const wrong = targetFault(next);
  const low = wrong ? null : lowTarget(next);
  // Asked about only if it was changed here, and saved only by its own button.
  const asking = low !== null && next.dailyKcal !== person.dailyKcal;

  const submit = (confirmed: boolean) => {
    setTried(true);
    if (unread.kcal || unread.protein || wrong) return;
    if (asking && !confirmed) return setAsked((n) => n + 1);
    const patch: Partial<Person> = {
      ...(next.dailyKcal !== person.dailyKcal && { dailyKcal: next.dailyKcal }),
      ...(next.proteinMinG !== person.proteinMinG && { proteinMinG: next.proteinMinG }),
    };
    if (Object.keys(patch).length === 0) return onSave(null);
    onSave({
      kind: 'savePerson',
      id: person.id,
      patch: { ...patch, ...(!(person.dailyKcal > 0) && { slotShares: sharesOf(person) }) },
    });
  };

  const said = tried && !unread.kcal && !unread.protein ? wrong : null;
  const kcalError =
    said === 'kcalMissing' || said === 'kcalWrong'
      ? t(`ui.settings.${said}`)
      : said === 'extras'
        ? t('ui.settings.extrasTooMuch', { kcal: formatKcal(person.bufferKcal) })
        : undefined;
  return (
    <form
      id={id}
      noValidate
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        submit(false);
      }}
    >
      <NumberField
        label={t('ui.settings.kcalLabel')}
        hint={t('ui.settings.kcalHint')}
        suffix={<Unit of="kcal" />}
        autoComplete="off"
        value={kcal === undefined ? person.dailyKcal || null : kcal}
        onChange={setKcal}
        onUnread={(bad) => setUnread((u) => ({ ...u, kcal: bad }))}
        onBlur={() => setLeft(true)}
        error={kcalError}
      />
      {low !== null && (left || tried) && (
        <div ref={notice} role="status" className={`${styles.notice} ${styles.stack}`}>
          <p>{t('ui.settings.kcalLow', { kcal: formatKcal(low) })}</p>
          {asking && (
            <Button onClick={() => submit(true)}>
              {t('ui.settings.kcalLowYes', { kcal: formatKcal(next.dailyKcal) })}
            </Button>
          )}
        </div>
      )}
      <NumberField
        label={t('ui.settings.proteinLabel')}
        hint={t('ui.settings.proteinHint')}
        suffix={<Unit of="gram" />}
        autoComplete="off"
        kind="decimal"
        value={protein === undefined ? person.proteinMinG || null : protein}
        onChange={setProtein}
        onUnread={(bad) => setUnread((u) => ({ ...u, protein: bad }))}
        error={said === 'proteinWrong' ? t('ui.settings.proteinWrong') : undefined}
      />
    </form>
  );
}
