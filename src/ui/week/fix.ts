// "Fix": the planner fills the meals without a dish, in one step that "Undo" takes back.
import type { DateStr, Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { fixInput, fixWeek, type Fixed } from '../model/fixWeek.ts';
import type { AppPort } from '../port.ts';
import { savePlan } from './savePlan.ts';

/** `none`: no dish was found, and nothing was changed. */
export type FixReply = 'fixed' | 'some' | 'none' | 'notSaved';

export async function fix(port: AppPort, planId: Id, today: DateStr, signal: AbortSignal): Promise<FixReply> {
  // First with the amounts of all other dishes as they are; only if that leaves a meal open,
  // with other amounts of what is not cooked yet.
  for (let loose = false, best: Fixed | null = null; ;) {
    const gather = () => {
      const s = port.getSnapshot();
      const plan = s.plans.find((p) => p.id === planId);
      return plan && { s, plan, input: fixInput(s, plan, today, loose) };
    };
    const before = gather();
    if (!before) return 'none';
    const result = await port.build(before.input, signal);
    signal.throwIfAborted();
    const now = gather();
    if (!now) return 'none';
    // The other phone changed something meanwhile: from the newest data once more.
    if (JSON.stringify([now.plan, now.input]) !== JSON.stringify([before.plan, before.input])) {
      loose = false;
      best = null;
      continue;
    }
    const built = 'plan' in result ? result.plan : result.closest;
    const found = fixWeek(now.s, now.plan, today, now.input, built);
    if (!best || found.left.length < best.left.length) best = found;
    if (best.left.length > 0 && !loose) {
      loose = true;
      continue;
    }
    if (!best.changed) return 'none';
    const said = t(best.left.length > 0 ? 'ui.week.fixedSome' : 'ui.week.fixed');
    if (!(await savePlan(port, best.plan, said))) return 'notSaved';
    return best.left.length > 0 ? 'some' : 'fixed';
  }
}
