// The Stock tab (WP-11, first step): what is at home, by place, with what has to be used
// first on top.
import { useState } from 'react';
import { t, tn } from '../../i18n/index.ts';
import { Button, LinkButton, Row, Rows, Screen, StateView } from '../base/index.ts';
import { usePort, useToday } from '../port.ts';
import { SyncStatus } from '../status/index.ts';
import { foodName } from '../week/names.ts';
import { useHeldStock } from './held.ts';
import { ItemSheet } from './ItemSheet.tsx';
import {
  amountText,
  dateText,
  isOver,
  misplaced,
  PLACES,
  sections,
  stateText,
  type StockRow,
} from './rows.ts';
import styles from './stock.module.css';

/** Where "Enter food" leads: each food then goes to its own usual place. */
export const ENTER_PATH = '/stock/enter/all';

export function StockScreen() {
  const port = usePort();
  const today = useToday();
  const held = useHeldStock(port);
  const s = held.shown;
  const [lot, setLot] = useState<string | null>(null);
  const found = sections(s, today);
  const empty = !found.soon.length && PLACES.every((place) => !found[place].length);

  const section = (key: 'soon' | (typeof PLACES)[number], rows: StockRow[]) =>
    rows.length > 0 && (
      <section key={key} className={styles.section}>
        <h2>{t(key === 'soon' ? 'stock.soon' : `stock.section.${key}`)}</h2>
        <Rows>
          {rows.map((row) => {
            const state = stateText(row, key === 'soon');
            return (
              <Row
                key={row.lot.id}
                title={foodName(s.ingredients, row.ingredient.id)}
                value={amountText(row.ingredient, row.item.grams)}
                detail={
                  <span className={isOver(row, today) || misplaced(row) ? styles.over : undefined}>
                    {dateText(row, today)}
                    {state && ` · ${state}`}
                  </span>
                }
                onClick={() => setLot(row.lot.id)}
              />
            );
          })}
        </Rows>
      </section>
    );

  return (
    <Screen
      title={t('stock.title')}
      actions={
        <>
          <SyncStatus from="stock" />
          {held.waiting > 0 && <Button onClick={held.show}>{tn('stock.waiting', held.waiting)}</Button>}
          {!empty && (
            <LinkButton variant="main" to={ENTER_PATH}>
              {t('stock.enter')}
            </LinkButton>
          )}
        </>
      }
    >
      {empty ? (
        <StateView
          text={t('stock.empty')}
          action={
            <LinkButton variant="main" to={ENTER_PATH}>
              {t('stock.enter')}
            </LinkButton>
          }
        />
      ) : (
        <>
          {section('soon', found.soon)}
          {PLACES.map((place) => section(place, found[place]))}
          <p className={styles.note}>{t('stock.advice')}</p>
        </>
      )}
      <ItemSheet shown={s} lotId={lot} onClose={() => setLot(null)} onStale={held.show} />
    </Screen>
  );
}
