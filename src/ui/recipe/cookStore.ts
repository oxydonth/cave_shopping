// What a cook has done with a batch, kept on this phone only: ticked steps, the
// amounts they started with, and what they typed at the scale. All of it belongs to
// one dish: after a swap the batch starts afresh.
import type { Id } from '../../domain/types.ts';

export interface PotDraft {
  potId: Id | null;
  /** As typed, so that nothing typed is ever lost or guessed. */
  reading: string;
}

export interface Cooking {
  recipeId?: Id;
  /** The dish was changed and the cook has not been told yet. */
  swapped?: boolean;
  done?: number[];
  /** `amountsKey` of what the cook has seen. */
  amounts?: string;
  /** By group; '' for a dish with one pot. */
  pots?: Record<string, PotDraft>;
}

const PREFIX = 'cave.cooking.';

/** Without storage the pages still work; they only forget on a reload. */
function stored(batchId: Id): Cooking {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PREFIX + batchId) ?? '{}');
    return typeof value === 'object' && value !== null ? (value as Cooking) : {};
  } catch {
    return {};
  }
}

/** What was kept for this dish; nothing of another one. */
export function readCooking(batchId: Id, recipeId: Id): Cooking {
  const kept = stored(batchId);
  return kept.recipeId === recipeId ? kept : {};
}

export function writeCooking(batchId: Id, recipeId: Id, patch: Cooking): void {
  const kept = stored(batchId);
  const same = kept.recipeId === recipeId;
  const base: Cooking = same ? kept : { recipeId, ...(kept.recipeId && { swapped: true }) };
  try {
    localStorage.setItem(PREFIX + batchId, JSON.stringify({ ...base, ...patch }));
  } catch {
    // Private mode or a full store.
  }
}

/** For a page of the dish: drops what belonged to another one, and remembers to say so. */
export function openCooking(batchId: Id, recipeId: Id): Cooking {
  const { recipeId: before } = stored(batchId);
  if (before && before !== recipeId) writeCooking(batchId, recipeId, {});
  return readCooking(batchId, recipeId);
}

/** For signing out: the next person on this phone starts with nothing. */
export function clearCooking(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    // No storage: nothing was kept.
  }
}
