// The routes of WP6, so that folders can link to each other without imports.
import type { DateStr, Id } from '../domain/types.ts';

export interface SwapOptions {
  mealKey?: string;
  recipeId?: Id;
  eaters?: Id[];
  until?: DateStr;
  /** A product that is not to be had: no dish whose pot needs it. */
  soldOut?: Id;
}

const query = (entries: Record<string, string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(entries)) if (value) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : '';
};

/** The plan's `openSwap(o)`: `navigate(swapPath(o))`. */
export const swapPath = ({ mealKey, recipeId, eaters, until, soldOut }: SwapOptions = {}) =>
  `/week/swap${query({ meal: mealKey, recipe: recipeId, eaters: eaters?.join(','), until, soldout: soldOut })}`;

export const recipePath = (recipeId: Id, batchId?: Id) =>
  `/recipe/${encodeURIComponent(recipeId)}${query({ batch: batchId })}`;
export const cookPath = (batchId: Id) => `/cook/${encodeURIComponent(batchId)}`;
export const weighPath = (batchId: Id) => `/weigh/${encodeURIComponent(batchId)}`;
export const FOODS_PATH = '/settings/foods';
/** Where a person's daily target is set. */
export const targetPath = (personId: Id) => `/settings/person/${encodeURIComponent(personId)}/target`;
export const START_PATH = '/start';
/** Signing in again while the entries here can still be used. */
export const SIGN_IN_PATH = '/start/sign-in';
export type StatusFrom = 'week' | 'list' | 'settings';
/** "How things stand"; `from`: the page that "Back" leads to. */
export const statusPath = (from: StatusFrom) => `/status${query({ from })}`;
