// Weighing: one pot per group goes on the scale, and every plate gets its grams.
import { useState } from 'react';
import { useParams } from 'react-router';
import { t } from '../../i18n/index.ts';
import { rowId } from '../../sync/index.ts';
import { Button, DishName, Screen, showBar, StateView } from '../base/index.ts';
import { NotFor } from '../foods/index.ts';
import { findBatch, guestsOf, mealsOf, servedDate } from '../model/recipeView.ts';
import { cookPath } from '../paths.ts';
import { newId, usePort, useSnapshot, useToday } from '../port.ts';
import {
  groupName,
  MarkCooked,
  openCooking,
  SwappedNotice,
  useWakeLock,
  useWeighing,
  writeCooking,
  type PotDraft,
} from '../recipe/index.ts';
import { Plates } from './Plates.tsx';
import { PotFields } from './Pot.tsx';
import styles from './weigh.module.css';

export function WeighScreen() {
  const { batchId = '' } = useParams();
  const recipeId = useSnapshot((s) => findBatch(s.plans, batchId)?.batch.recipeId ?? '');
  // A swapped dish starts with empty pots.
  return <Weighing key={`${batchId}|${recipeId}`} batchId={batchId} recipeId={recipeId} />;
}

function Weighing({ batchId, recipeId }: { batchId: string; recipeId: string }) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const wake = useWakeLock();
  const [swapped, setSwapped] = useState(() => !!recipeId && !!openCooking(batchId, recipeId).swapped);
  const [typed, setTyped] = useState<Record<string, PotDraft>>({});
  const weighing = useWeighing(batchId, typed);

  if (!weighing) {
    return (
      <Screen title={t('ui.weigh.title')} back="/week">
        <StateView text={t('ui.recipe.unknown')} />
      </Screen>
    );
  }
  const { plan, batch, recipe, items, named, logs, pots, blocked, cooked } = weighing;

  const change = (group: string | null, draft: PotDraft) => {
    const key = group ?? '';
    setTyped({ ...typed, [key]: draft });
    writeCooking(batchId, recipe.id, {
      pots: { ...openCooking(batchId, recipe.id).pots, [key]: draft },
    });
  };
  const read = () => {
    setSwapped(false);
    writeCooking(batchId, recipe.id, { swapped: false });
  };
  const changed = pots.filter(
    (p) => p.net !== null && p.net > 0 && (p.logged === null || Math.abs(p.net - p.logged) > 0.001),
  );

  const save = async () => {
    const cookedOn = logs[0]?.cookedOn ?? today;
    const opId = newId();
    await port.dispatch({
      opId,
      kind: 'rows',
      puts: changed.map((p) => ({
        table: 'cook_logs',
        id: rowId('cook_logs', { batchId, group: p.group }),
        patch: { batchId, group: p.group, cookedOn, netG: p.net, potId: p.draft.potId },
      })),
    });
    // Shown from the saved weights again, also after Undo.
    setTyped({});
    showBar({ message: t('ui.weigh.saved'), undo: opId });
  };

  const meals = mealsOf(plan, batchId);
  return (
    <Screen
      title={t('ui.weigh.title')}
      back={batch.cooked ? '/week' : cookPath(batchId)}
      actions={
        batch.cooked ? (
          changed.length > 0 && (
            <Button variant="main" disabled={blocked} onClick={() => void save()}>
              {t('ui.weigh.save')}
            </Button>
          )
        ) : (
          <MarkCooked batchId={batchId} logs={cooked} variant="main" disabled={blocked} cookedNow />
        )
      }
    >
      <p className={styles.dish}>
        <DishName recipe={recipe} />
      </p>
      <NotFor batchId={batchId} />
      {swapped && <SwappedNotice onRead={read} />}
      {batch.cooked && <MarkCooked batchId={batchId} />}
      <Plates
        meals={meals}
        guests={guestsOf(plan, batch)}
        day={servedDate(meals, today)}
        pots={pots.map((p) => ({ group: p.group, net: p.net !== null && p.net > 0 ? p.net : null }))}
        items={items}
        me={s.me}
        profiles={s.profiles}
        ingredients={s.ingredients}
      />
      {pots.map((p) => (
        <PotFields
          key={p.group ?? ''}
          title={named ? groupName(p.group) : undefined}
          pots={s.pots}
          draft={p.draft}
          onChange={(draft) => change(p.group, draft)}
          net={p.net}
          problem={p.problem}
          rawGrams={p.rawGrams}
        />
      ))}
      {wake === 'refused' && <p className={styles.quiet}>{t('ui.recipe.screenMayOff')}</p>}
    </Screen>
  );
}
