// Cooking: all steps on one page in large type, each with its amounts. A tap marks a
// step as done; the screen stays on.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { t, tn } from '../../i18n/index.ts';
import { formatWeight } from '../../i18n/format.ts';
import { Button, Card, DishName, LinkButton, ProductName, Screen, StateView } from '../base/index.ts';
import { CheckPack, NotFor, TookOrdinary } from '../foods/index.ts';
import { amountsKey, findBatch } from '../model/recipeView.ts';
import { recipePath, weighPath } from '../paths.ts';
import { useSnapshot } from '../port.ts';
import { stepsOf } from './Amounts.tsx';
import { openCooking, writeCooking } from './cookStore.ts';
import { MarkCooked } from './MarkCooked.tsx';
import styles from './recipe.module.css';
import { SwappedNotice } from './SwappedNotice.tsx';
import { useDish } from './useDish.ts';
import { useWakeLock } from './useWakeLock.ts';

export function CookScreen() {
  const { batchId = '' } = useParams();
  const recipeId = useSnapshot((s) => findBatch(s.plans, batchId)?.batch.recipeId ?? '');
  // A new batch or a swapped dish starts with its own ticks.
  return <Cooking key={`${batchId}|${recipeId}`} batchId={batchId} />;
}

function Cooking({ batchId }: { batchId: string }) {
  const { s, recipe, items, batch, meals, check } = useDish(null, batchId);
  const steps = stepsOf(recipe, items, s.ingredients);
  const wake = useWakeLock();
  const key = recipe ? amountsKey(recipe, items) : '';
  const [stored] = useState(() => (recipe ? openCooking(batchId, recipe.id) : {}));
  const [done, setDone] = useState<number[]>(stored.done ?? []);
  const [swapped, setSwapped] = useState(stored.swapped);
  // What the cook has seen: a later change of the portions is said, never slipped in.
  const [seen, setSeen] = useState(stored.amounts ?? key);

  useEffect(() => {
    if (recipe) writeCooking(batchId, recipe.id, { amounts: seen, done, swapped });
  }, [batchId, recipe, seen, done, swapped]);

  if (!recipe || !batch) {
    return (
      <Screen title={t('ui.recipe.cooking')} back="/week">
        <StateView text={t('ui.recipe.unknown')} />
      </Screen>
    );
  }

  const toggle = (n: number) => {
    const next = done.includes(n) ? done.filter((d) => d !== n) : [...done, n];
    setDone(next);
  };
  const plate = items.filter((i) => i.plate);

  return (
    <Screen
      title={<DishName recipe={recipe} />}
      back={recipePath(recipe.id, batchId)}
      actions={
        <LinkButton variant="main" to={weighPath(batchId)}>
          {batch.cooked ? t('ui.recipe.portions') : t('ui.recipe.weigh')}
        </LinkButton>
      }
    >
      <NotFor batchId={batchId} />
      <TookOrdinary batchId={batchId} />
      <CheckPack foods={check} />
      <p className={styles.wake} role="status">
        {wake === 'on' ? t('ui.recipe.screenOn') : wake === 'refused' ? t('ui.recipe.screenMayOff') : ''}
      </p>
      {swapped && <SwappedNotice onRead={() => setSwapped(false)} />}
      {seen !== key && (
        <Card title={t('ui.recipe.changed')}>
          <p role="alert">{t('ui.recipe.changedText')}</p>
          <Button onClick={() => setSeen(key)}>{t('ui.recipe.understood')}</Button>
        </Card>
      )}
      {recipe.prepAhead && (
        <Card title={tn('ui.recipe.ahead', recipe.prepAhead.hours)}>
          <p>{recipe.prepAhead.text}</p>
        </Card>
      )}
      <ol className={styles.steps} aria-label={t('ui.recipe.steps')}>
        {steps.map((step, n) => {
          const ticked = done.includes(n);
          return (
            <li key={n}>
              <button type="button" className={styles.step} aria-pressed={ticked} onClick={() => toggle(n)}>
                <span className={styles.stepNumber}>
                  {ticked ? t('ui.recipe.stepDone', { n: n + 1 }) : t('ui.recipe.step', { n: n + 1 })}
                </span>
                <span lang="en" className={styles.stepText}>
                  {step}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {plate.length > 0 && (
        <Card title={t('ui.recipe.onPlate')}>
          {plate.map((item) => (
            <p key={item.ingredientId} className={styles.plateLine}>
              <ProductName ingredient={s.ingredients.get(item.ingredientId)} translate />{' '}
              <strong className={styles.amount}>
                {meals.length > 1
                  ? t('ui.recipe.inAll', { amount: formatWeight(item.grams) })
                  : formatWeight(item.grams)}
              </strong>
            </p>
          ))}
        </Card>
      )}
      <MarkCooked batchId={batchId} cookedNow />
    </Screen>
  );
}
