import type { AppSlot } from '../../app/slot-types.ts';
import { stockIcon } from '../../app/icons.tsx';
import { Placeholder } from '../../app/Placeholder.tsx';
import { FreezeCard, ListFreezeCard, useFreezeAfterShopping, useHasFreezeLines } from './FreezeCard.tsx';

const slot: AppSlot = {
  id: 'stock',
  // The star keeps the sub-paths inside this slot.
  routes: [{ path: 'stock/*', element: <Placeholder titleKey="stock.title" /> }],
  nav: [{ to: '/stock', labelKey: 'stock.title', icon: stockIcon, order: 30, place: 'tab' }],
  panels: {
    WeekCard: [{ Component: FreezeCard, useHasContent: useHasFreezeLines }],
    ListHeader: [{ Component: ListFreezeCard, useHasContent: useFreezeAfterShopping }],
  },
};

export default slot;
