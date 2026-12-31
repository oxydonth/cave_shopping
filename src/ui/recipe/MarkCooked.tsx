// Also for the meal sheet (step 2b). Example of `cookBatch`.
import { t } from '../../i18n/index.ts';
import { Button, showBar } from '../base/index.ts';
import { cookUses } from '../model/inventory.ts';
import { newId, usePort, useToday } from '../port.ts';

export function MarkCooked({ batchId }: { batchId: string }) {
  const port = usePort();
  const today = useToday();
  const mark = async () => {
    const s = port.getSnapshot();
    const plan = s.plans.find((p) => p.batches.some((b) => b.id === batchId));
    if (!plan) return;
    const batches = cookUses(plan, [batchId], [], s.stock, s.recipes, s.ingredients, today);
    const opId = newId();
    // The store wants a log: it carries the day. Weighing fills the weight and pot.
    const log = { batchId, group: null, cookedOn: today, netGrams: null, potId: null };
    await port.dispatch({ opId, kind: 'cookBatch', batches, logs: [log] });
    showBar({ message: t('ui.recipe.markedCooked'), undo: opId });
  };
  return <Button onClick={() => void mark()}>{t('ui.recipe.cooked')}</Button>;
}
