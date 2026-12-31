// Where the app gets its store from; `null` until `openSync` is in src/sync.
import type { Sync } from '../../sync/index.ts';

export type Open = () => Promise<Sync>;

// Switching the app on is this one line:
// export const open: Open | null = async () => (await import('../../sync/index.ts')).openSync({ baseUrl: location.origin });
export const open: Open | null = null;
