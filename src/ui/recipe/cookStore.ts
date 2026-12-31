// What a cook has done with a batch, kept on this phone only: ticked steps, the
// amounts they started with, and what they typed at the scale.
import type { Id } from '../../domain/types.ts';

export interface PotDraft {
  potId: Id | null;
  reading: number | null;
}

export interface Cooking {
  done?: number[];
  /** `amountsKey` of what the cook has seen. */
  amounts?: string;
  /** By group; '' for a dish with one pot. */
  pots?: Record<string, PotDraft>;
}

const key = (batchId: Id) => `cave.cooking.${batchId}`;

/** Without storage the pages still work; they only forget on a reload. */
export function readCooking(batchId: Id): Cooking {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(batchId)) ?? '{}');
    return typeof value === 'object' && value !== null ? (value as Cooking) : {};
  } catch {
    return {};
  }
}

export function writeCooking(batchId: Id, patch: Cooking): void {
  try {
    localStorage.setItem(key(batchId), JSON.stringify({ ...readCooking(batchId), ...patch }));
  } catch {
    // Private mode or a full store.
  }
}
