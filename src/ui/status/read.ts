// Which overruled changes were read about. Kept as long as the store keeps them: until
// the app is opened anew.
import { useSyncExternalStore } from 'react';
import type { Id } from '../../domain/types.ts';
import type { AppPort } from '../port.ts';

const NONE: ReadonlySet<Id> = new Set();
const byPort = new WeakMap<AppPort, ReadonlySet<Id>>();
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};

export function markRead(port: AppPort, ids: readonly Id[]): void {
  byPort.set(port, new Set([...(byPort.get(port) ?? NONE), ...ids]));
  for (const listener of listeners) listener();
}
export const useRead = (port: AppPort): ReadonlySet<Id> =>
  useSyncExternalStore(subscribe, () => byPort.get(port) ?? NONE);
