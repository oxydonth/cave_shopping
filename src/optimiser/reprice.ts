// The same week at other prices, for a moved shopping day or "on Thursday it would be cheaper".
import type { OptimiseInput, PriceQuote, ShopOption } from '../domain/types.ts';
import { keptIn } from './exact.ts';
import { factsOf } from './explain.ts';
import { inOrder } from './in-order.ts';
import { priceWeek } from './price.ts';
import { openWorld } from './world.ts';

/**
 * Dishes and amounts stay, packs are chosen anew. `input` holds the day of the trip and its offers.
 * Throws if the week cannot be bought in these shops on that day: an unknown price is never a price of 0.
 */
export function reprice(option: ShopOption, input: OptimiseInput, quotes: PriceQuote[]): ShopOption {
  const world = openWorld(inOrder({ ...input, quotes }), [...option.chains].sort());
  const shops = option.chains.map((chain) => world.chains.indexOf(chain));
  const found = priceWeek(world, option.plan, shops, keptIn(world, option.plan));
  const { uses, boughtFor, problems, ...priced } = found;
  const why = problems.find((problem) => problem.severity === 'error');
  if (why) throw new Error(`This week cannot be bought: ${[why.code, why.ingredientId, why.date].join(' ')}`);
  // Why a dish was chosen stays true; what it uses and which offers are left may be others on that day.
  const whyOf = new Map(option.meals.map(({ batchId, why }) => [batchId, why]));
  const meals = factsOf(world, option.plan, { uses, boughtFor, lines: priced.lines }).map((facts) => ({
    ...facts,
    why: whyOf.get(facts.batchId) ?? 'price',
  }));
  return { ...option, ...priced, meals };
}
