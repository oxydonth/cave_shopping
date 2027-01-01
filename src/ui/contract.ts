// Types of other packages that screens see. WP5 is merged; `Allocation` comes from
// the stand-in of model/logic.ts until WP4 is.
import type { Id, Problem, WeekPlan } from '../domain/types.ts';

export type { Ask, LactoseGroup, Swaps } from '../domain/types.ts';

export type { Reply, SignInReply, SyncState, UndoReply } from '../sync/index.ts';
export type { Refused, SyncData } from '../sync/index.ts';
export type { Allocation } from './model/logic.ts';

export type BuildResult =
  { plan: WeekPlan } | { impossible: Problem[]; proven: boolean; closest: WeekPlan; problems: Problem[] };

/** What WP11's `cookUses` gives. */
export type CookUses = { batchId: Id; uses: { lotId: Id; grams: number; opens: boolean }[] }[];
