// The one short reason beside each of the best three dishes of the swap list.
import type { Id } from '../../domain/types.ts';
import type { SwapCandidate } from './swapCandidates.ts';

export type Reason =
  { why: 'soon' | 'uses'; food: Id } | { why: 'all' | 'quick' | 'near' | 'buy' | 'fastest' };

/** Minutes up to which a dish counts as quick. */
const QUICK = 30;

const change = (c: SwapCandidate) => Object.values(c.kcalChange).reduce((a, k) => a + Math.abs(k), 0);

/**
 * A reason for each, the same one not twice where there is another; `null` where
 * nothing sets the dish apart from the others.
 */
export function swapReasons(best: readonly SwapCandidate[]): (Reason | null)[] {
  const least = (of: (c: SwapCandidate) => number) => Math.min(...best.map(of));
  const nearest = least(change);
  const buy = least((c) => c.missing);
  const fastest = least((c) => c.minutes);
  const said = new Set<string>();
  return best.map((c) => {
    const found: Reason[] = [];
    if (c.usesSoon[0]) found.push({ why: 'soon', food: c.usesSoon[0] });
    if (!c.missing) found.push({ why: 'all' });
    if (c.minutes <= QUICK) found.push({ why: 'quick' });
    for (const food of c.atHome) found.push({ why: 'uses', food });
    if (change(c) === nearest) found.push({ why: 'near' });
    if (c.missing === buy) found.push({ why: 'buy' });
    if (c.minutes === fastest) found.push({ why: 'fastest' });
    const key = (r: Reason) => ('food' in r ? `${r.why} ${r.food}` : r.why);
    const reason = found.find((r) => !said.has(key(r))) ?? null;
    if (reason) said.add(key(reason));
    return reason;
  });
}
