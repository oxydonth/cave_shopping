import type { BlsFood } from './lib/bls.mjs';

type Offered = { code: string; de: string; en: string };
export interface Entry {
  id: string;
  name: { de: string; en: string };
  state: string;
  candidates: Offered[];
  cookedCandidates?: Offered[];
}
type Seed = {
  id: string;
  name: { de: string; en: string };
  state: string;
  search: { de: string; en: string };
  cookedFactor?: number;
  infusion?: boolean;
};

export const BATCH_SIZE: number;
export const README: string;
export function makeBatches(
  seeds: Seed[],
  foods: ReadonlyMap<string, BlsFood>,
  ids?: readonly string[],
  size?: number,
): Entry[][];
export function checkAnswers(batch: Entry[], answers: unknown): string[];
export function checkFolder(dir: string): string[];
export function writeBatches(dir: string, batches: Entry[][]): void;
