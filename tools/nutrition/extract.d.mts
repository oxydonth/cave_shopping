import type { Archive, BlsFood } from './lib/bls.mjs';

export function archivePath(path: string | undefined, root?: string): string;
export function makeExtract(
  matches: Record<string, { code: string; cookedCode?: string }>,
  archive: Archive,
): {
  attribution: string;
  sha256: string;
  version: string;
  foods: Record<string, Omit<BlsFood, 'code' | 'traces'>>;
};
export function score(seed: Seed, food: { de: string; en: string }): number;
export function candidates(
  seed: Seed,
  foods: ReadonlyMap<string, BlsFood>,
  count?: number,
): { code: string; de: string; en: string }[];
type Seed = { state: string; search: { de: string; en: string } };
