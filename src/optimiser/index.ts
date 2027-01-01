// The cheapest good week and the shop for it. Pure: the worker and tests call it, screens use `client.ts`.
import type { OptimiseInput, OptimiseResult } from '../domain/types.ts';
import { compare } from './shops.ts';

/** `onProgress` gets the part that is done, from 0 to 1. `signal` only helps callers in the same thread. */
export function optimise(
  input: OptimiseInput,
  onProgress?: (done: number) => void,
  signal?: AbortSignal,
): OptimiseResult {
  return compare(input, { ...(onProgress && { onProgress }), ...(signal && { signal }) }).result;
}
