// "⋯" of a row: how much was taken, or the typed text itself.
import { useState } from 'react';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { t } from '../../i18n/index.ts';
import type { Ingredient, ListItem } from '../../domain/types.ts';
import { Button, Field, NumberField, Sheet, Stepper } from '../base/index.ts';
import { packsOf } from '../model/deriveList.ts';
import { amountOf, pieceGrams, sizeOf, sizesOf } from '../model/shopping.ts';
import { neededText, partText } from './amountText.ts';
import { ItemName } from './ItemName.tsx';

type Packs = ListItem['packs'];

/** What one step of a size is called: "Pack of 10 eggs", "1 tin, 240 g". */
function sizeLabel(ingredient: Ingredient, grams: number): string {
  const size = sizeOf(ingredient, grams);
  const [part] = amountOf(ingredient, [{ grams, count: 1 }]);
  if (size.loose && size.pieces) return t('ui.list.loose');
  if (part?.kind === 'pieces') return t('ui.list.boxOf', { what: partText(part) });
  return partText(part!);
}

function Amount({
  item,
  ingredient,
  onTaken,
  onClose,
}: {
  item: ListItem;
  ingredient: Ingredient;
  onTaken: (packs: Packs) => void;
  onClose: () => void;
}) {
  const start = packsOf(item);
  // Loose goods without a piece weight are weighed, everything else is counted.
  const weighed =
    pieceGrams(ingredient) === undefined &&
    (ingredient.packs.length === 0 || ingredient.packs.every((p) => p.label === 'lose'));
  const [counts, setCounts] = useState<Record<number, number>>(() =>
    Object.fromEntries(start.map((p) => [p.grams, p.count])),
  );
  const [weight, setWeight] = useState<number | null>(
    Math.round(start.reduce((sum, p) => sum + p.grams * p.count, 0)),
  );
  const taken: Packs = weighed
    ? weight && weight > 0
      ? [{ grams: weight, count: 1 }]
      : []
    : sizesOf(ingredient, start).flatMap((grams) => (counts[grams] ? [{ grams, count: counts[grams] }] : []));
  return (
    <Sheet
      open
      title={<ItemName item={item} ingredient={ingredient} />}
      onClose={onClose}
      footer={
        <Button variant="main" disabled={taken.length === 0} onClick={() => onTaken(taken)}>
          {t('ui.list.save')}
        </Button>
      }
    >
      {weighed ? (
        <NumberField label={t('ui.list.weight')} value={weight} onChange={setWeight} suffix="g" />
      ) : (
        sizesOf(ingredient, start).map((grams) => (
          <Stepper
            key={grams}
            label={sizeLabel(ingredient, grams)}
            value={counts[grams] ?? 0}
            onChange={(count) => setCounts((old) => ({ ...old, [grams]: count }))}
            max={99}
          />
        ))
      )}
      {/* Under the steppers: with large text they have to be in sight. */}
      {item.neededGrams !== null && <p>{neededText(ingredient, item.neededGrams, 'ui.list.weekNeeds')}</p>}
      <SlotPanels place="ListItemMenu" props={{ item }} />
    </Sheet>
  );
}

export function RowSheet({
  item,
  ingredient,
  onTaken,
  onText,
  onRemove,
  onClose,
}: {
  item: ListItem;
  ingredient?: Ingredient;
  onTaken: (packs: Packs) => void;
  onText: (text: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(item.text);
  const remove = item.source === 'manual' && (
    <Button variant="danger" onClick={onRemove}>
      {t('ui.list.remove')}
    </Button>
  );
  if (ingredient && item.source === 'plan')
    return <Amount item={item} ingredient={ingredient} onTaken={onTaken} onClose={onClose} />;
  return (
    <Sheet
      open
      title={<ItemName item={item} ingredient={ingredient} />}
      onClose={onClose}
      footer={
        <>
          {!ingredient && (
            <Button variant="main" disabled={!text.trim()} onClick={() => onText(text.trim())}>
              {t('ui.list.textSave')}
            </Button>
          )}
          {remove}
        </>
      }
    >
      {!ingredient && (
        <Field label={t('ui.list.text')} value={text} onChange={setText} dir="auto" maxLength={200} />
      )}
      <SlotPanels place="ListItemMenu" props={{ item }} />
    </Sheet>
  );
}
