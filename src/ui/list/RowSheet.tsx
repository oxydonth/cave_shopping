// "⋯" of a row: how much was taken, or the typed text itself.
import { useState } from 'react';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { t } from '../../i18n/index.ts';
import { formatDate } from '../../i18n/format.ts';
import type { Id, Ingredient, ListItem, Recipe } from '../../domain/types.ts';
import { Button, DishName, Field, NumberField, Sheet, Stepper } from '../base/index.ts';
import { GotFreeFor } from '../foods/index.ts';
import { packsOf } from '../model/deriveList.ts';
import { amountOf, pieceGrams, sizeOf, sizesOf, type MealUse } from '../model/shopping.ts';
import { neededText, partText } from './amountText.ts';
import { ItemName } from './ItemName.tsx';
import { SoldOut } from './SoldOut.tsx';
import styles from './list.module.css';

type Packs = ListItem['packs'];

interface Uses {
  meals: MealUse[];
  recipes: ReadonlyMap<Id, Recipe>;
}

/** "Wednesday dinner: Barley and mushroom pot": what the food is bought for. */
function Meals({ meals, recipes }: Uses) {
  if (meals.length === 0) return null;
  return (
    <ul className={styles.meals} aria-label={t('ui.list.for')}>
      {meals.map((use) => (
        <li key={use.batchId}>
          {use.meals
            .map((m) =>
              t('ui.list.meal', { day: formatDate(m.date, 'weekday'), slot: t(`ui.list.slot.${m.slot}`) }),
            )
            .join(', ')}
          {': '}
          <DishName recipe={recipes.get(use.recipeId)!} />
        </li>
      ))}
    </ul>
  );
}

/** What the row offers where a lactose-free version is concerned (`SoldOut.tsx`). */
interface Ordinary {
  /** The row asks for a version that pots still to be cooked hold. */
  onTake?: (() => void) | undefined;
  /** Pots were bought the ordinary one of this row's food: it can be taken back. */
  onGotFree?: (() => void) | undefined;
}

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
  meals,
  recipes,
  onTake,
  onGotFree,
  onTaken,
  onClose,
}: Uses &
  Ordinary & {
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
  const [isSoldOut, setSoldOut] = useState(false);
  const taken: Packs = weighed
    ? weight && weight > 0
      ? [{ grams: weight, count: 1 }]
      : []
    : sizesOf(ingredient, start).flatMap((grams) => (counts[grams] ? [{ grams, count: counts[grams] }] : []));
  if (isSoldOut && onTake) {
    return (
      <Sheet open title={<ItemName item={item} ingredient={ingredient} />} onClose={onClose}>
        <SoldOut version={ingredient.id} onLeave={onClose} onTake={onTake} />
      </Sheet>
    );
  }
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
      <Meals meals={meals} recipes={recipes} />
      {onTake && <Button onClick={() => setSoldOut(true)}>{t('ui.list.onlyOrdinary')}</Button>}
      {onGotFree && (
        <>
          <GotFreeFor food={ingredient.id} />
          <Button onClick={onGotFree}>{t('ui.foods.gotFree')}</Button>
        </>
      )}
      <SlotPanels place="ListItemMenu" props={{ item }} />
    </Sheet>
  );
}

export function RowSheet({
  item,
  ingredient,
  meals,
  recipes,
  onTake,
  onGotFree,
  onTaken,
  onText,
  onRemove,
  onClose,
}: Uses &
  Ordinary & {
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
    return <Amount {...{ item, ingredient, meals, recipes, onTake, onGotFree, onTaken, onClose }} />;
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
