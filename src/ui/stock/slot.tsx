import type { AppSlot } from '../../app/slot-types.ts';
import { stockIcon } from '../../app/icons.tsx';
import { Placeholder } from '../../app/Placeholder.tsx';
import { FreezeCard, useHasFreezeLines } from './FreezeCard.tsx';

const freeze = { Component: FreezeCard, useHasContent: useHasFreezeLines };

const slot: AppSlot = {
  id: 'stock',
  // The star keeps the sub-paths inside this slot.
  routes: [{ path: 'stock/*', element: <Placeholder titleKey="stock.title" /> }],
  nav: [{ to: '/stock', labelKey: 'stock.title', icon: stockIcon, order: 30, place: 'tab' }],
  panels: { WeekCard: [freeze], ListHeader: [freeze] },
};

export default slot;
