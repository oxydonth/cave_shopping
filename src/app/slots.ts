// The registry. Its order is the order of panels and, outermost first, of Providers.
import sync from '../sync/slot.tsx';
import barcode from '../ui/barcode/slot.tsx';
import offerEntry from '../ui/offer-entry/slot.tsx';
import offers from '../ui/offers/slot.tsx';
import ownRecipes from '../ui/own-recipes/slot.tsx';
import progress from '../ui/progress/slot.tsx';
import receipts from '../ui/receipts/slot.tsx';
import ui from '../ui/slot.tsx';
import stock from '../ui/stock/slot.tsx';
import type { AppSlot } from './slot-types.ts';

export const slots: AppSlot[] = [
  sync,
  ui,
  offerEntry,
  receipts,
  offers,
  stock,
  ownRecipes,
  progress,
  barcode,
];
