import { hideBar } from '../base/index.ts';
import { clearCooking } from '../recipe/index.ts';

/** The language is set for the phone, whoever uses it. */
const STAYS = 'cave_shopping:lang';

/** What this phone keeps beside the store: ticked steps, scale readings, pages left, "Undo". */
export function forgetHere(): void {
  clearCooking();
  hideBar();
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('cave_shopping:') && key !== STAYS) localStorage.removeItem(key);
  } catch {
    // A browser that gives no such storage holds nothing either.
  }
}
