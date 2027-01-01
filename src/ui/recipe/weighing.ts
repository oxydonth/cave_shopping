// The pots of a batch: what was typed at the scale, what is saved, and what that
// makes of each. The weighing page shows it, and "Mark as cooked" takes it along
// from wherever it is tapped.
import type { CookLog, Id } from '../../domain/types.ts';
import { parseNumber } from '../../i18n/format.ts';
import { dishId, isKnown, itemsForBatch } from '../model/logic.ts';
import { DAY_ONLY, findBatch, groupOf, lastPot, potGroups } from '../model/recipeView.ts';
import { useSnapshot } from '../port.ts';
import { readCooking, type PotDraft } from './cookStore.ts';

/** Grams as typed: "1620", "1620,5", "1620 g". `'wrong'` for anything else. */
export function parseReading(text: string): number | 'wrong' | null {
  if (!text.trim()) return null;
  const number = text.trim().replace(/\s*g$/i, '');
  return parseNumber(number, 'integer') ?? parseNumber(number, 'decimal') ?? 'wrong';
}

export type PotProblem = 'wrong' | 'noPot' | 'tooLittle';

export type CookedPot = Pick<CookLog, 'group' | 'netGrams' | 'potId'>;

export function useWeighing(batchId: Id, typed: Readonly<Record<string, PotDraft>> = {}) {
  const s = useSnapshot((snapshot) => snapshot);
  const found = findBatch(s.plans, batchId);
  const recipe = found && s.recipes.get(found.batch.recipeId);
  if (!found || !recipe || !isKnown(s, found.batch)) return null;
  const { plan, batch } = found;
  const stored = readCooking(batchId, recipe.id).pots ?? {};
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
    // What was typed now wins; then a saved weight; then what was typed before.
    const draft: PotDraft = typed[group ?? ''] ??
      (logged === null ? stored[group ?? ''] : undefined) ?? {
        potId: loggedPot?.id ?? lastPot(s.cookLogs, group, s.pots, sameDish),
        reading: logged !== null && loggedPot ? String(logged + loggedPot.emptyGrams) : '',
      };
    const pot = s.pots.find((p) => p.id === draft.potId);
    const reading = parseReading(draft.reading);
    const net =
      typeof reading === 'number' && pot
        ? reading - pot.emptyGrams
        : reading === null && !loggedPot
          ? logged
          : null;
    const problem: PotProblem | null =
      reading === 'wrong'
        ? 'wrong'
        : reading !== null && !pot
          ? 'noPot'
          : net !== null && net <= 0
            ? 'tooLittle'
            : null;
    const rawGrams = items
      .filter((i) => !i.plate && groupOf(i, named) === group)
      .reduce((sum, i) => sum + i.grams, 0);
    return { group, draft, net: problem === 'wrong' ? null : net, problem, rawGrams, logged };
  });

  const weighed: CookedPot[] = pots.flatMap(({ group, net, draft }) =>
    net !== null && net > 0 ? [{ group, netGrams: net, potId: draft.potId }] : [],
  );
  return {
    plan,
    batch,
    recipe,
    items,
    named,
    logs,
    pots,
    blocked: pots.some((p) => p.problem !== null),
    // A mark without weights must not overwrite the weights of the other phone.
    cooked: weighed.length ? weighed : [{ group: DAY_ONLY, netGrams: null, potId: null }],
  };
}
