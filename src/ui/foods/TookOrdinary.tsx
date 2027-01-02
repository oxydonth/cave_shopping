// "Bought with lactose for this dish: yoghurt", on the dish and when cooking, with the way back for
// who had the lactose-free one after all.
import { t } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import type { Id } from '../../domain/types.ts';
import { Button, showBar } from '../base/index.ts';
import { newId, usePort, useSnapshot, useToday } from '../port.ts';
import { gotLactoseFree, tookOrdinary } from '../model/ordinary.ts';
import { GotFreeFor } from './GotFreeFor.tsx';
import styles from './foods.module.css';

export function TookOrdinary({ batchId }: { batchId?: Id | undefined }) {
  const s = useSnapshot((snapshot) => snapshot);
  const port = usePort();
  const today = useToday();
  const batch = s.plans.flatMap((plan) => plan.batches).find((b) => b.id === batchId);
  // Only a food that this dish takes, and only while the pot is still to be cooked.
  const foods = (batch?.ordinary ?? []).filter((food) =>
    tookOrdinary(s, food, today).some(
      ({ batch: pot, recipe }) =>
        pot.id === batchId && recipe.items.some(({ ingredientId: id }) => (pot.swaps?.[id] ?? id) === food),
    ),
  );
  const name = (id: Id) => s.ingredients.get(id)?.name[getLang() === 'de' ? 'de' : 'en'] ?? id;

  const takeBack = async (food: Id) => {
    const opId = newId();
    try {
      await port.dispatch({ opId, kind: 'rows', puts: gotLactoseFree(port.getSnapshot(), food, today) });
      showBar({ message: t('ui.foods.gotFreeDone', { food: name(food) }), undo: opId });
    } catch {
      showBar({ message: t('ui.foods.notSaved') });
    }
  };

  return foods.map((food) => (
    <div key={food} className={styles.ordinary}>
      <p>{t('ui.foods.boughtOrdinary', { food: name(food) })}</p>
      <GotFreeFor food={food} />
      <Button onClick={() => void takeBack(food)}>{t('ui.foods.gotFree')}</Button>
    </div>
  ));
}
