import { SHARE_TOLERANCE } from './limits.ts';

/**
 * Divides one weighed group by share, unrounded. On later days divide each share by the sum of the
 * shares still in the pot. Throws `RangeError` if the numbers cannot be right.
 */
export function plateGrams(
  netGrams: number,
  shares: { mealKey: string; share: number }[],
): Record<string, number> {
  if (!(netGrams > 0) || !Number.isFinite(netGrams)) throw new RangeError(`Not a net weight: ${netGrams}`);
  let sum = 0;
  const plates: Record<string, number> = {};
  for (const { mealKey, share } of shares) {
    if (!(share >= 0)) throw new RangeError(`Not a share: ${share}`);
    sum += share;
    plates[mealKey] = (plates[mealKey] ?? 0) + netGrams * share;
  }
  if (sum > 1 + SHARE_TOLERANCE) throw new RangeError(`The shares add up to ${sum}`);
  return plates;
}
