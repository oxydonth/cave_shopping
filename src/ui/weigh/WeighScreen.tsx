// Weighing: one pot per group goes on the scale, and every plate gets its grams.
import { useState } from 'react';
import { useParams } from 'react-router';
import { t } from '../../i18n/index.ts';
import { rowId } from '../../sync/index.ts';
import { Button, DishName, Screen, showBar, StateView } from '../base/index.ts';
import { dishId, itemsForBatch } from '../model/logic.ts';
import {
  findBatch,
  groupOf,
  guestsOf,
  lastPot,
  mealsOf,
  potGroups,
  servedDate,
} from '../model/recipeView.ts';
import { cookPath } from '../paths.ts';
import { newId, usePort, useSnapshot, useToday } from '../port.ts';
import {
  groupName,
  MarkCooked,
  readCooking,
  useWakeLock,
  writeCooking,
  type PotDraft,
} from '../recipe/index.ts';
import { Plates } from './Plates.tsx';
import { PotFields } from './Pot.tsx';
import styles from './weigh.module.css';

export function WeighScreen() {
  const { batchId = '' } = useParams();
  return <Weighing key={batchId} batchId={batchId} />;
}

function Weighing({ batchId }: { batchId: string }) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const wake = useWakeLock();
  // Once cooked, the saved weights count, not what this phone had typed before.
  const [drafts, setDrafts] = useState<Record<string, PotDraft>>(() =>
    findBatch(port.getSnapshot().plans, batchId)?.batch.cooked ? {} : (readCooking(batchId).pots ?? {}),
  );

  const found = findBatch(s.plans, batchId);
  const recipe = found && s.recipes.get(found.batch.recipeId);
  if (!found || !recipe) {
    return (
      <Screen title={t('ui.weigh.title')} back="/week">
        <StateView text={t('ui.recipe.unknown')} />
      </Screen>
    );
  }
  const { plan, batch } = found;
  const items = itemsForBatch(plan, batchId, s.recipes, s.ingredients);
  const named = items.some((i) => !i.plate && i.group !== undefined);
  const logs = s.cookLogs.filter((l) => l.batchId === batchId);
  const sameDish = new Set(
    s.plans
      .flatMap((p) => p.batches)
      .filter((b) => {
        const other = s.recipes.get(b.recipeId);
        return other && dishId(other) === dishId(recipe);
      })
      .map((b) => b.id),
  );

  const pots = potGroups(items).map((group) => {
    const log = logs.find((l) => l.group === group);
    const logged = log?.netGrams ?? null;
    const loggedPot = s.pots.find((p) => p.id === log?.potId);
    // What was typed wins; then what is saved; then the pot used last time.
    const draft: PotDraft = drafts[group ?? ''] ?? {
      potId: loggedPot?.id ?? lastPot(s.cookLogs, group, s.pots, sameDish),
      reading: logged !== null && loggedPot ? logged + loggedPot.emptyGrams : null,
    };
    const pot = s.pots.find((p) => p.id === draft.potId);
    const net =
      draft.reading !== null && pot
        ? draft.reading - pot.emptyGrams
        : draft.reading === null && !loggedPot
          ? logged
          : null;
    const rawGrams = items
      .filter((i) => !i.plate && groupOf(i, named) === group)
      .reduce((sum, i) => sum + i.grams, 0);
    return { group, draft, net, rawGrams, logged };
  });

  const change = (group: string | null, draft: PotDraft) => {
    const next = { ...drafts, [group ?? '']: draft };
    setDrafts(next);
    writeCooking(batchId, { pots: next });
  };
  const blocked = pots.some(
    (p) => (p.net !== null && p.net <= 0) || (p.draft.reading !== null && p.net === null),
  );
  const weighed = pots.map((p) => ({
    group: p.group,
    netGrams: p.net !== null && p.net > 0 ? p.net : null,
    potId: p.net !== null && p.net > 0 ? p.draft.potId : null,
  }));
  const changed = pots.filter((p) => p.net !== null && p.net > 0 && p.net !== p.logged);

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
    setDrafts({});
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
          <MarkCooked batchId={batchId} logs={weighed} variant="main" disabled={blocked} cookedNow />
        )
      }
    >
      <p className={styles.dish}>
        <DishName recipe={recipe} />
      </p>
      {batch.cooked && <MarkCooked batchId={batchId} />}
      <Plates
        meals={meals}
        guests={guestsOf(plan, batch)}
        day={servedDate(meals, today)}
        pots={weighed.map((p) => ({ group: p.group, net: p.netGrams }))}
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
          rawGrams={p.rawGrams}
        />
      ))}
      {wake === 'refused' && <p className={styles.quiet}>{t('ui.recipe.screenMayOff')}</p>}
    </Screen>
  );
}
