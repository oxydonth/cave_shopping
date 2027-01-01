// Each minute the server is asked again, and meanwhile the state says only "syncing".
// What was so before is shown until the answer is there: nothing blinks, and a question
// that somebody is answering stays.
import { useSnapshot, usePort, type AppPort, type SyncState } from '../port.ts';

/** The last answer of the server, by port; none after signing out. */
const answers = new WeakMap<AppPort, SyncState['server'] | undefined>();

/** Follows the server's state for as long as the port lives, also where no page shows it. */
export function followServer(port: AppPort): void {
  if (answers.has(port)) return;
  const note = () => {
    const { account, server } = port.getSnapshot().sync;
    // What was so for the one who left says nothing to who signs in next.
    if (account === 'out') answers.set(port, undefined);
    else if (server !== 'syncing') answers.set(port, server);
  };
  answers.set(port, undefined);
  note();
  port.subscribe(note);
  // The connection is back: that there was none is no longer the last word.
  window.addEventListener('online', () => {
    const held = answers.get(port);
    if (held === 'offline' || held === 'unreachable') answers.set(port, undefined);
  });
}

/** `sync` with the last server state that was an answer; "syncing" if there was none yet. */
export function heldSync(port: AppPort, sync: SyncState): SyncState {
  followServer(port);
  return sync.server === 'syncing' ? { ...sync, server: answers.get(port) ?? 'syncing' } : sync;
}

export const useHeldSync = (): SyncState =>
  heldSync(
    usePort(),
    useSnapshot((s) => s.sync),
  );

/** Until the round under way has ended, or for `ms`. */
export function roundOver(port: AppPort, ms = 10_000): Promise<void> {
  const over = () => port.getSnapshot().sync.server !== 'syncing';
  if (over()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      stop();
      clearTimeout(late);
      resolve();
    };
    const stop = port.subscribe(() => over() && done());
    const late = setTimeout(done, ms);
  });
}
