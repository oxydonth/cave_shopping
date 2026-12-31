// A changed plan as one undoable step, its shops unchanged, with the bar.
import type { WeekPlan, Write } from '../../domain/types.ts';
import { showBar } from '../base/index.ts';
import { newId, type AppPort } from '../port.ts';

export async function savePlan(
  port: AppPort,
  plan: WeekPlan,
  message: string,
  puts?: Write[],
): Promise<void> {
  const opId = newId();
  const chains = port.getSnapshot().planInfo.get(plan.id)?.chains ?? [];
  await port.dispatch({ opId, kind: 'savePlan', plan, chains, ...(puts && { puts }) });
  showBar({ message, undo: opId });
}
