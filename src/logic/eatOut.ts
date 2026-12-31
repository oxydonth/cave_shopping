import type { DateStr, Id, Problem, Slot, WeekInput, WeekPlan } from '../domain/types.ts';
import { notBuilt } from './not-built.ts';

/** `stock` is the whole stock, and `freezerGrams` what is left of this week's limit. */
export type EatOutContext = WeekInput & { today: DateStr; bought: boolean; open?: WeekPlan[] };
export interface EatOutOption {
  plan: WeekPlan;
  move: 'later' | 'freeze' | 'drop' | 'smaller';
  problems: Problem[];
  freeze?: { stockId: Id; grams: number }[];
}

/** Repairs a week after meals were moved out of the house; best option first, always at least one. */
export const eatOut: (
  plan: WeekPlan,
  who: Id[],
  date: DateStr,
  slots: Slot[],
  as: 'eatenOut' | 'skipped',
  kcalAssumed: Record<string, number>,
  ctx: EatOutContext,
) => { options: EatOutOption[] } = () => notBuilt('eatOut');
