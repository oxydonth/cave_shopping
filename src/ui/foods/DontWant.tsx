// For the recipe page (step 2c puts it in an ingredient row). Example of `setAvoid`.
import { useState } from 'react';
import { t } from '../../i18n/index.ts';
import { Button, ProductName, Segments, Sheet } from '../base/index.ts';
import { newId, usePort, useSnapshot } from '../port.ts';

export function FoodChoiceSheet({
  personId,
  ingredientId,
  onClose,
}: {
  personId: string;
  /** `null`: closed. */
  ingredientId: string | null;
  onClose: () => void;
}) {
  const port = usePort();
  const ingredient = useSnapshot((s) => s.ingredients.get(ingredientId ?? ''));
  const never = useSnapshot((s) =>
    s.people
      .find((p) => p.id === personId)
      ?.avoids.some((a) => 'ingredientId' in a.what && a.what.ingredientId === ingredientId),
  );
  return (
    <Sheet
      open={ingredientId !== null}
      title={<ProductName ingredient={ingredient} translate />}
      onClose={onClose}
    >
      <Segments
        label={t('ui.foods.choice')}
        value={never ? 'never' : 'all'}
        options={[
          { value: 'all', label: t('ui.foods.all') },
          { value: 'never', label: t('ui.foods.never') },
        ]}
        onChange={(choice) => {
          const what = { ingredientId: ingredientId! };
          const set = choice === 'never' ? [{ what, when: 'always' as const }] : [];
          void port.dispatch({ opId: newId(), kind: 'setAvoid', personId, set, clear: [what] });
        }}
      />
    </Sheet>
  );
}

export function DontWant({ ingredientId }: { ingredientId: string }) {
  const me = useSnapshot((s) => s.me);
  const [open, setOpen] = useState(false);
  if (!me) return null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>{t('ui.foods.dontWant')}</Button>
      <FoodChoiceSheet
        personId={me}
        ingredientId={open ? ingredientId : null}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
