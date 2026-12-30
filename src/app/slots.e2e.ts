// What `#slots` means in the `e2e` build: no server, and the fake port instead of
// the real one. The release build refuses to contain this file.
import { FakeProvider } from '../ui/fake/index.tsx';
import type { AppSlot } from './slot-types.ts';
import { slots as real } from './slots.ts';

export const slots: AppSlot[] = real.map((slot) => {
  if (slot.id === 'sync') return { ...slot, Provider: undefined };
  if (slot.id === 'ui') return { ...slot, Provider: FakeProvider };
  return slot;
});
