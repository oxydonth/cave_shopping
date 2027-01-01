// One thing at home, tapped: put the amount right, used up, thrown away, opened, into the
// freezer or out of it, moved, another date. Each is one step with "Undo", stored as the
// freezer card stores it.
import { useState } from 'react';
import type { StockAction } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { isFrozenGoods } from '../../logic/place.ts';
import { isLoose } from '../../logic/packs.ts';
import { Button, NumberField, Sheet } from '../base/index.ts';
import { canFreeze } from '../model/inventory.ts';
import { useSnapshot, useToday, type Snapshot } from '../port.ts';
import { foodName } from '../week/names.ts';
import { DateForm, dateWords } from './DateForm.tsx';
import {
  amountText,
  byPiece,
  dateText,
  isOver,
  misplaced,
  mustBeCold,
  stateText,
  stockRows,
  type StockRow,
} from './rows.ts';
import styles from './stock.module.css';
import { useStore } from './store.ts';

/** What the row of this lot says now; `undefined` once it is gone. */
const find = (s: Snapshot, id: string): StockRow | undefined => stockRows(s).find((r) => r.lot.id === id);

export function ItemSheet({
  shown,
  lotId,
  onClose,
}: {
  /** What the page shows, which the other phone's changes have not moved. */
  shown: Snapshot;
  lotId: string | null;
  onClose: () => void;
}) {
  const row = lotId === null ? undefined : find(shown, lotId);
  if (!row) return null;
  return <Item key={row.lot.id} row={row} onClose={onClose} />;
}

function Item({ row, onClose }: { row: StockRow; onClose: () => void }) {
  const today = useToday();
  const ingredients = useSnapshot((s) => s.ingredients);
  const store = useStore();
  const { lot, item, ingredient, dates } = row;
  const pieces = byPiece(ingredient);
  const each = pieces ? ingredient.gramsPerPiece! : 1;
  const [amount, setAmount] = useState<number | null>(Math.round((2 * item.grams) / each) / 2);
  const [dating, setDating] = useState(false);

  /** On the newest data, and only while it is still there. */
  const act = async (actions: (now: StockRow) => StockAction[], said: string) => {
    const done = await store((s) => {
      const now = find(s, lot.id);
      return now ? actions(now) : null;
    }, said);
    if (done) onClose();
  };
  const move = (place: StockRow['item']['place'], said: string) =>
    void act(() => [{ do: 'move', lotId: lot.id, place }], said);

  const frozen = item.place === 'freezer';
  const over = isOver(row, today);
  // What stood where it should not is only brought into the cold or thrown away.
  const wrong = misplaced(row);
  const freeze =
    !frozen && !wrong && ingredient.keepsDays.frozen !== undefined && canFreeze(item, ingredient, today);
  const canOpen = !frozen && !over && !wrong && !item.opened && !isLoose(ingredient);
  // Out of the cupboard always; into it only what need not be kept cold, and nothing thawed.
  const other = item.place === 'fridge' ? 'cupboard' : 'fridge';
  const canMove =
    !frozen && !over && (other === 'fridge' || (!item.thawed && !mustBeCold(ingredient, item.opened)));
  // Where the date on the pack counts: not for opened or thawed food, nor long frozen.
  const packCounts = (!frozen || isFrozenGoods(ingredient)) && ['bought', 'pack', 'guess'].includes(dates.by);
  const state = stateText(row, true);

  return (
    <Sheet open title={foodName(ingredients, ingredient.id)} onClose={onClose}>
      <div className={styles.block}>
        <p>
          {amountText(ingredient, item.grams)} · {state}
        </p>
        <p className={over ? styles.over : undefined}>{dateText(row, today)}</p>
        {freeze === 'thawed' && <p className={styles.note}>{t('stock.item.noRefreeze')}</p>}
        {wrong && !over && <p className={styles.over}>{t('stock.item.cold')}</p>}
      </div>
      {/* Raw and thawed food past its date: nothing but away, or a mistyped date (WP-11). */}
      {!over && (
        <form
          className={styles.line}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (amount === null || amount < 0) return;
            void act(
              () => [{ do: 'count', lotId: lot.id, grams: amount * each, rough: false }],
              t('stock.item.countedBar'),
            );
          }}
        >
          <NumberField
            label={t(pieces ? 'stock.item.pieces' : 'stock.item.grams')}
            kind="decimal"
            value={amount}
            onChange={setAmount}
          />
          <Button type="submit" disabled={amount === null}>
            {t('stock.item.count')}
          </Button>
        </form>
      )}
      <div className={styles.buttons}>
        {!over && (
          <Button
            onClick={() =>
              void act(
                () => [{ do: 'count', lotId: lot.id, grams: 0, rough: false }],
                t('stock.item.usedUpBar'),
              )
            }
          >
            {t('stock.item.usedUp')}
          </Button>
        )}
        <Button
          onClick={() =>
            void act(
              (now) => [{ do: 'waste', lotId: lot.id, grams: now.item.grams }],
              t('stock.freeze.threwBar'),
            )
          }
        >
          {t('stock.freeze.threw')}
        </Button>
        {canOpen && (
          <Button
            onClick={() => {
              // Some things go into the fridge once they are open.
              const open: StockAction = { do: 'open', lotId: lot.id };
              const chill = item.place === 'cupboard' && mustBeCold(ingredient, true);
              const moved: StockAction[] = chill ? [{ do: 'move', lotId: lot.id, place: 'fridge' }] : [];
              void act(
                () => [open, ...moved],
                t(chill ? 'stock.item.openedColdBar' : 'stock.item.openedBar'),
              );
            }}
          >
            {t('stock.item.open')}
          </Button>
        )}
        {freeze === true && (
          <Button onClick={() => move('freezer', t('stock.freeze.frozenBar'))}>
            {t('stock.item.freeze')}
          </Button>
        )}
        {frozen && (
          <Button onClick={() => move('fridge', t('stock.freeze.thawedBar'))}>
            {t('stock.item.takeOut')}
          </Button>
        )}
        {canMove && (
          <Button onClick={() => move(other, t(`stock.item.movedBar.${other}`))}>
            {t(`stock.item.move.${other}`)}
          </Button>
        )}
        {packCounts && (
          <Button aria-expanded={dating} onClick={() => setDating(!dating)}>
            {t('stock.freeze.changeDate')}
          </Button>
        )}
      </div>
      {packCounts && dating && (
        <div className={styles.line}>
          <DateForm
            ingredient={ingredient}
            boughtOn={dates.boughtOn}
            entered={lot.origin === 'entry'}
            onSave={(date) =>
              void act(
                () => [{ do: 'date', lotId: lot.id, useBy: date }],
                t('stock.item.dateBar', { date: dateWords(date) }),
              )
            }
          />
        </div>
      )}
      <p className={styles.note}>{t('stock.advice')}</p>
    </Sheet>
  );
}
