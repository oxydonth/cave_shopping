import { SlotPanels } from '../../app/SlotPanels.tsx';
import { t } from '../../i18n/index.ts';
import type { Ingredient, ListItem } from '../../domain/types.ts';
import { Badge, Button, CheckRow } from '../base/index.ts';
import { packsOf } from '../model/deriveList.ts';
import { amountText, neededText } from './amountText.ts';
import { ItemName, plainName } from './ItemName.tsx';
import styles from './list.module.css';

export function ListRow({
  item,
  ingredient,
  freeze,
  check,
  inTrolley,
  onTick,
  onMore,
  onTake,
}: {
  item: ListItem;
  ingredient?: Ingredient;
  /** Part of it goes into the freezer at home. */
  freeze: boolean;
  /** Little lactose and no version: somebody who eats it has not ticked it. */
  check: boolean;
  /** Listed under the trolley. A row in its aisle keeps its size when it is ticked. */
  inTrolley: boolean;
  onTick: (checked: boolean) => void;
  onMore: () => void;
  /** A speciality item that can be taken along on this trip. */
  onTake?: () => void;
}) {
  const amount = amountText(ingredient, packsOf(item));
  const needed = !inTrolley && ingredient && item.neededGrams !== null;
  return (
    <CheckRow
      checked={item.checked}
      onChange={onTick}
      title={
        <span data-row={item.id}>
          <ItemName item={item} ingredient={ingredient} />
        </span>
      }
      detail={
        (amount || needed || check) && (
          <>
            {(amount || needed) && (
              <span>
                <span className={styles.amount}>{amount}</span>
                {needed && ` · ${neededText(ingredient, item.neededGrams!)}`}
              </span>
            )}
            {check && <strong className={styles.check}>{t('ui.list.checkPack')}</strong>}
          </>
        )
      }
      badges={
        <>
          {freeze && !inTrolley && <Badge>{t('ui.list.freeze')}</Badge>}
          <SlotPanels place="ListItemExtras" props={{ itemId: item.id }} />
        </>
      }
      end={
        <>
          <Button
            variant="quiet"
            aria-label={t('ui.list.more', { name: plainName(item, ingredient) })}
            onClick={onMore}
          >
            ⋯
          </Button>
          {onTake && (
            <div className={styles.take}>
              <Button onClick={onTake}>{t('ui.list.toTrip')}</Button>
            </div>
          )}
        </>
      }
    />
  );
}
