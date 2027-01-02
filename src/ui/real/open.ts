// Where the app gets its store from. The `e2e` build puts the made-up one in its place.
import type { Sync } from '../../sync/index.ts';

export type Open = () => Promise<Sync>;

export const open: Open = async () => {
  const { openSync } = await import('../../sync/index.ts');
  // This app's own release, not the server's: after an update, what an older app had refused is
  // tried again once it is the newer app that runs, not when the old one is only reloaded.
  return openSync({ baseUrl: location.origin, release: __APP_VERSION__ });
};
