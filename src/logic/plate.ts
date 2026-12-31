import { notBuilt } from './not-built.ts';

/**
 * Divides one weighed group by share, unrounded. On later days divide each share by the sum of the
 * shares still in the pot. Throws `RangeError` if the numbers cannot be right.
 */
export const plateGrams: (
  netGrams: number,
  shares: { mealKey: string; share: number }[],
) => Record<string, number> = () => notBuilt('plateGrams');
