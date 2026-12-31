// Each minute the server is asked again, and meanwhile the state says only "syncing".
// What was so before is shown until the answer is there: nothing blinks, and a question
// that somebody is answering stays.
import { useSnapshot, usePort, type AppPort, type SyncState } from '../port.ts';

const before = new WeakMap<AppPort, SyncState['server']>();

/** `sync` with the last server state that was an answer; "syncing" if there was none yet. */
export function heldSync(port: AppPort, sync: SyncState): SyncState {
  if (sync.server !== 'syncing') before.set(port, sync.server);
  return { ...sync, server: before.get(port) ?? sync.server };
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
