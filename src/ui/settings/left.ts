// What would be lost if this phone were emptied now: what the server surely has, and what
// may be only here (WP-5, sections 3 and 4).
import type { SyncState } from '../port.ts';

/**
 * - `all`: it answered, and has everything that was sent.
 * - `nothing`: all data was deleted there.
 * - `old`: only what it had before everything was deleted.
 * - `unsure`: it was not asked, or its answer does not tell. A deletion, or a restored
 *   copy, which also ends every session, may be behind it.
 */
export type OnServer = 'all' | 'nothing' | 'old' | 'unsure';

/** A new state does not compile until somebody has decided this. */
const ON_SERVER: Record<SyncState['server'], OnServer> = {
  ok: 'all',
  full: 'all',
  restored: 'all',
  reset: 'nothing',
  wipeUnknown: 'old',
  syncing: 'unsure',
  offline: 'unsure',
  unreachable: 'unsure',
  storageFull: 'unsure',
  upgrade: 'unsure',
  noHousehold: 'unsure',
};

/** What would get the rest to the server. */
export type Help = 'never' | 'signIn' | 'decide' | 'update' | 'room' | 'owner' | 'full' | 'refused' | 'wait';

export interface Left {
  server: OnServer;
  /** The server takes this phone for someone else: it has or keeps no weight of its person. */
  own: boolean;
  /** Changes that are only here. */
  unsent: number;
  /** This phone may hold the last copy of something. */
  last: boolean;
  help: Help;
}

function helpFor(sync: SyncState, unsent: number): Help {
  const { server } = sync;
  if (server === 'reset') return 'never';
  if (sync.account === 'signInAgain' || server === 'noHousehold') return 'signIn';
  if (server === 'wipeUnknown') return 'decide';
  if (server === 'upgrade') return 'update';
  if (server === 'storageFull') return 'room';
  if (sync.wrongPerson) return 'owner';
  if (server === 'full') return 'full';
  return sync.rejected > 0 && sync.rejected >= unsent ? 'refused' : 'wait';
}

export function whatIsLeft(sync: SyncState): Left {
  const known = ON_SERVER[sync.server];
  const server = sync.account === 'signInAgain' && known === 'all' ? 'unsure' : known;
  // Refused changes are counted among the unsent ones.
  const unsent = Math.max(sync.unsent, sync.rejected);
  const own = sync.wrongPerson;
  return {
    server,
    own,
    unsent,
    last: server !== 'all' || own || unsent > 0,
    help: helpFor(sync, unsent),
  };
}
