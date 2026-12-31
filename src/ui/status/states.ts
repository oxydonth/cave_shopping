// Which states hold, and which one the label names if several do (WP-6, section 4).
import type { Id } from '../../domain/types.ts';
import type { Snapshot } from '../port.ts';

/**
 * The first that holds is the one named; the page "How things stand" explains all.
 * First what loses entries, then what stops the exchange until somebody acts, then
 * news to be read, then the connection, and last what settles by itself.
 */
export const ORDER = [
  'storageFull',
  'upgrade',
  'reset',
  'signIn', // before `wipeUnknown`, whose answer needs it
  'wipeUnknown',
  'wrongPerson',
  'full',
  'overruled',
  'twoPlans',
  'offline',
  'unreachable',
  'rejected',
  'listOutOfDate',
  'restored',
] as const;
export type StateId = (typeof ORDER)[number];

/** `read`: the overruled changes that somebody has read about. */
export function statesOf(
  { sync, listOutOfDate }: Pick<Snapshot, 'sync' | 'listOutOfDate'>,
  read: ReadonlySet<Id> = new Set(),
): StateId[] {
  const { server } = sync;
  const holds: Partial<Record<StateId, boolean>> = {
    signIn: sync.account === 'signInAgain' || server === 'noHousehold',
    wrongPerson: sync.wrongPerson,
    overruled: sync.overruled.some((id) => !read.has(id)),
    twoPlans: sync.planConflicts.length > 0,
    rejected: sync.rejected > 0,
    listOutOfDate: listOutOfDate === true,
  };
  return ORDER.filter((id) => holds[id] ?? id === server);
}
