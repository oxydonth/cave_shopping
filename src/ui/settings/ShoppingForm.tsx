// The regular shopping day, and the state whose public holidays close the shops.
import { useState } from 'react';
import type { Settings } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import { SelectField } from '../base/index.ts';
import { addDays, REGIONS, shoppingDayFor, weekStartOf } from '../model/logic.ts';
import { useSnapshot, useToday } from '../port.ts';
import type { Step } from './save.tsx';
import styles from './settings.module.css';

type Weekday = Settings['shoppingWeekday'];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const satisfies readonly Weekday[];

/** 2027-01-04 is a Monday. */
export const weekdayName = (day: Weekday) => formatDate(addDays('2027-01-04', day - 1), 'weekday');
export const regionName = (code: string) => t(`ui.settings.region.${code}` as MessageKey);

/** The next day the household shops, today included. */
export function nextShoppingDay(today: string, weekday: Weekday, region: string | null) {
  const usual = addDays(weekStartOf(today, weekday), 6);
  const day = shoppingDayFor(addDays(usual, 1), weekday, region);
  if (day >= today) return { day, usual };
  const later = addDays(usual, 7);
  return { day: shoppingDayFor(addDays(later, 1), weekday, region), usual: later };
}

export function ShoppingForm({
  id,
  ask,
  onSave,
}: {
  id: string;
  /** The state must be chosen: at the first start "None" is an answer too. */
  ask?: boolean;
  onSave: (step: Step | null) => void;
}) {
  const stored = useSnapshot((s) => s.settings);
  const today = useToday();
  const [day, setDay] = useState<Weekday>();
  const [region, setRegion] = useState<string>();
  const [tried, setTried] = useState(false);

  const weekday = day ?? stored.shoppingWeekday;
  const state = region ?? stored.holidayRegion ?? (ask ? '' : 'none');
  const holidayRegion = state === 'none' || state === '' ? null : state;
  const next = nextShoppingDay(today, weekday, holidayRegion);
  const days = WEEKDAYS.filter((d) => d !== 7 || stored.shoppingWeekday === 7);
  const states = REGIONS.map((code) => ({ value: code, label: regionName(code) })).sort((a, b) =>
    a.label.localeCompare(b.label, getLang()),
  );

  return (
    <form
      id={id}
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (state === '') return;
        const patch: Partial<Settings> = {
          ...(weekday !== stored.shoppingWeekday && { shoppingWeekday: weekday }),
          ...(holidayRegion !== stored.holidayRegion && { holidayRegion }),
        };
        onSave(Object.keys(patch).length ? { kind: 'saveSettings', patch } : null);
      }}
    >
      <SelectField
        label={t('ui.settings.shoppingDayLabel')}
        value={String(weekday)}
        onChange={(value) => setDay(Number(value) as Weekday)}
        options={days.map((d) => ({ value: String(d), label: weekdayName(d) }))}
      />
      <SelectField
        label={t('ui.settings.regionLabel')}
        value={state}
        onChange={setRegion}
        options={[
          ...(state === '' ? [{ value: '', label: t('ui.settings.choose') }] : []),
          { value: 'none', label: t('ui.settings.regionNone') },
          ...states,
        ]}
      />
      {tried && state === '' && (
        <p role="alert" className={styles.error}>
          {t('ui.settings.regionMissing')}
        </p>
      )}
      <p className={styles.muted}>{t('ui.settings.regionText')}</p>
      {state !== '' && (
        <p role="status">
          {t(next.day === next.usual ? 'ui.settings.nextTrip' : 'ui.settings.nextTripMoved', {
            weekday: formatDate(next.day, 'weekday'),
            day: formatDate(next.day, 'day'),
          })}
        </p>
      )}
    </form>
  );
}
