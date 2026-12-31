import { hideBar } from '../base/index.ts';
import { clearCooking } from '../recipe/index.ts';
import { clearStart } from '../start/progress.ts';

/** What this phone keeps beside the store: ticked steps, scale readings, pages left, "Undo". */
export function forgetHere(): void {
  clearCooking();
  clearStart();
  hideBar();
}
