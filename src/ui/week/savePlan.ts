// One undoable step with its bar; a save that fails says so.
import type { WeekPlan, Write } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { showBar } from '../base/index.ts';
import { newId, type AppPort, type Change } from '../port.ts';

type Step<C = Change> = C extends Change ? Omit<C, 'opId'> : never;

/** `false` if nothing was saved. Without a `message` success shows no bar. */
export async function save(port: AppPort, step: Step, message?: string): Promise<boolean> {
  const opId = newId();
  try {
    await port.dispatch({ ...step, opId } as Change);
  } catch {
    showBar({ message: t('ui.week.saveFailed') });
    return false;
  }
  if (message) showBar({ message, undo: opId });
  return true;
}

/** A changed plan, its shops unchanged. */
export function savePlan(port: AppPort, plan: WeekPlan, message?: string, puts?: Write[]): Promise<boolean> {
  const chains = port.getSnapshot().planInfo.get(plan.id)?.chains ?? [];
  return save(port, { kind: 'savePlan', plan, chains, ...(puts && { puts }) }, message);
}
