// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- switch on: delete the next line when src/logic is merged
// @ts-nocheck
// Type test: `model/logic.ts` and src/logic have the same signatures. Nothing imports
// this file; `npm run typecheck` reads it.
import * as days from '../../logic/days.ts';
import * as eat from '../../logic/eatOut.ts';
import * as fit from '../../logic/fit.ts';
import * as holidays from '../../logic/holidays.ts';
import * as nutrition from '../../logic/nutrition.ts';
import * as packs from '../../logic/packs.ts';
import * as plate from '../../logic/plate.ts';
import * as portions from '../../logic/portions.ts';
import * as stock from '../../logic/stock.ts';
import * as validate from '../../logic/validate.ts';
import * as mine from './logic.ts';

/** Both ways, parameters one by one: a missing or extra parameter fails. */
type Same<A, B> = A extends (...a: infer P) => infer R
  ? B extends (...a: infer Q) => infer S
    ? [Mutual<Required<P>, Required<Q>>, Mutual<P['length'], Q['length']>, Mutual<R, S>] extends [
        true,
        true,
        true,
      ]
      ? true
      : false
    : false
  : Mutual<A, B>;
type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same = <T extends true>() => undefined as T | void;

same<Same<typeof mine.mealKey, typeof nutrition.mealKey>>();
same<Same<typeof mine.guestKey, typeof nutrition.guestKey>>();
same<Same<typeof mine.dishId, typeof nutrition.dishId>>();
same<Same<typeof mine.batchItems, typeof nutrition.batchItems>>();
same<Same<typeof mine.nutrition, typeof nutrition.nutrition>>();
same<Same<typeof mine.mealNutrition, typeof nutrition.mealNutrition>>();
same<Same<typeof mine.itemsForBatch, typeof nutrition.itemsForBatch>>();
same<Same<typeof mine.recipeLabels, typeof fit.recipeLabels>>();
same<Same<typeof mine.fitFor, typeof fit.fitFor>>();
same<Same<typeof mine.allowedFor, typeof fit.allowedFor>>();
same<Same<typeof mine.plateGrams, typeof plate.plateGrams>>();
same<Same<typeof mine.shopOpen, typeof holidays.shopOpen>>();
same<Same<typeof mine.shoppingDayFor, typeof holidays.shoppingDayFor>>();
same<Same<typeof mine.weekStartOf, typeof holidays.weekStartOf>>();
same<Same<typeof mine.diffDays, typeof days.daysBetween>>();
same<Same<typeof mine.allocate, typeof stock.allocate>>();
same<Same<typeof mine.needs, typeof stock.needs>>();
same<Same<typeof mine.stockAfterShopping, typeof stock.stockAfterShopping>>();
same<Same<typeof mine.stockAfterCooking, typeof stock.stockAfterCooking>>();
same<Same<typeof mine.toPacks, typeof packs.toPacks>>();
same<Same<typeof mine.createPortioner, typeof portions.createPortioner>>();
same<Same<typeof mine.setPortions, typeof portions.setPortions>>();
same<Same<typeof mine.validateWeek, typeof validate.validateWeek>>();
same<Same<typeof mine.eatOut, typeof eat.eatOut>>();
