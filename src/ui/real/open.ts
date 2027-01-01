// Where the app gets its store from. The `e2e` build puts the made-up one in its place.
import { loadConfig } from '../../app/config.ts';
import type { Sync } from '../../sync/index.ts';

export type Open = () => Promise<Sync>;

export const open: Open = async () => {
  const [{ openSync }, config] = await Promise.all([import('../../sync/index.ts'), loadConfig()]);
  // The release: after an update, what an older app had refused is tried again.
  return openSync({ baseUrl: location.origin, ...(config && { release: config.release }) });
};
