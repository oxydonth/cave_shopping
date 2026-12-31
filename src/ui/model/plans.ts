import type { DateStr, Id, WeekPlan } from '../../domain/types.ts';
import type { SyncData } from '../contract.ts';
import { addDays, diffDays } from './logic.ts';

/** The plan of the week that holds `date`; of two, the one chosen later (docs/plans/WP-6.md). */
export function planAt(data: Pick<SyncData, 'plans' | 'planInfo'>, date: DateStr): WeekPlan | undefined {
  const chosenAt = (id: Id) => data.planInfo.get(id)?.chosenAt ?? '';
  return data.plans
    .filter((p) => diffDays(p.weekStart, date) >= 0 && diffDays(date, addDays(p.weekStart, 6)) >= 0)
    .sort((a, b) => chosenAt(b.id).localeCompare(chosenAt(a.id)))[0];
}
