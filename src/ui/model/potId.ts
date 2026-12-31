import type { Id } from '../../domain/types.ts';
import { uuidV5 } from '../../sync/ids.ts';

/**
 * The id of a pot that a screen adds to a plan: the same on both phones for the same meal, and
 * in the form of a UUID, as the server takes no other.
 */
export const potId = (...parts: string[]): Id =>
  uuidV5('5f0c7d7e-3b0a-4c52-9f0e-6a1d2b8c4e17', JSON.stringify(parts));
