// The one place screens import planning logic from: src/logic (WP4). `buildWeek` is
// not here but `AppPort.build`, and `eatOut` runs in the planner's worker.
export { addDays, diffDays, weekday, weekStartOf } from '../../domain/dates.ts';
export { eatOut, type EatOutContext, type EatOutOption } from '../../logic/eatOut.ts';
export {
  allowedFor,
  fitFor,
  lactoseRows,
  notFor,
  recipeLabels,
  withoutFrom,
  type Fit,
} from '../../logic/fit.ts';
export { isKnown, unknownDishes, type UnknownDish } from '../../logic/fixed.ts';
export { REGIONS, shopOpen, shoppingDayFor } from '../../logic/holidays.ts';
export { BUFFER_MAX, LABELS, plannedKcal, SHARE_TOLERANCE, SLOTS } from '../../logic/limits.ts';
export { guestShare } from '../../logic/nutrition.ts';
export {
  batchItems,
  dishId,
  guestKey,
  isByPlanner,
  itemsForBatch,
  mealKey,
  mealNutrition,
  nutrition,
  outKcal,
} from '../../logic/nutrition.ts';
export type { BatchItem, CookItem, Nutrients } from '../../logic/nutrition.ts';
export { toPacks, type PacksFor } from '../../logic/packs.ts';
export { plateGrams } from '../../logic/plate.ts';
export {
  createPortioner,
  setPortions,
  type Portioned,
  type Portioner,
  type PortionOptions,
} from '../../logic/portions.ts';
export {
  allocate,
  needs,
  stockAfterCooking,
  stockAfterShopping,
  type AllocateOptions,
  type Allocation,
  type StockUse,
} from '../../logic/stock.ts';
export { potOf, recipeFood } from '../../logic/pot.ts';
export {
  deriveSwaps,
  eatersOf,
  isDue,
  PRINT_VERSION,
  asOrdinary,
  sameSwaps,
  swapsFor,
  swapsPrint,
  withSwaps,
} from '../../logic/swaps.ts';
export { checkPeople, checkWeek, validateWeek, type ValidateOptions } from '../../logic/validate.ts';
