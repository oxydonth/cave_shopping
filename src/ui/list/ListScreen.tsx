// Example only (step 2d): ticking a row. The real list is grouped by aisle.
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { formatPack } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { CheckRow, ProductName, Rows, Screen, StateView } from '../base/index.ts';
import { newId, usePort, useSnapshot } from '../port.ts';
import { StatusArea } from '../status/index.ts';

export function ListScreen() {
  const port = usePort();
  const list = useSnapshot((s) => s.list.filter((i) => !i.finished));
  const ingredients = useSnapshot((s) => s.ingredients);
  return (
    <Screen title={t('ui.list')}>
      <StatusArea />
      {list.length === 0 && <StateView text={t('ui.list.empty')} />}
      <Rows>
        {list.map((item) => (
          <CheckRow
            key={item.id}
            checked={item.checked}
            onChange={(checked) =>
              void port.dispatch({
                opId: newId(),
                kind: 'checkItem',
                itemId: item.id,
                packs: checked ? item.packs : null,
              })
            }
            title={<ProductName ingredient={ingredients.get(item.ingredientId ?? '')} text={item.text} />}
            detail={item.packs.map((p) => formatPack(p.count, p.grams)).join(', ')}
            badges={<SlotPanels place="ListItemExtras" props={{ itemId: item.id }} />}
          />
        ))}
      </Rows>
    </Screen>
  );
}
