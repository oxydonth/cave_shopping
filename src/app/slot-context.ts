import { createContext } from 'react';
import type { AppSlot } from './slot-types.ts';

/** So that slot code never imports the registry. */
export const SlotsContext = createContext<AppSlot[]>([]);
