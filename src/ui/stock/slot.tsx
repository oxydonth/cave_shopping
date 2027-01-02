import type { AppSlot } from '../../app/slot-types.ts';
import { stockIcon } from '../../app/icons.tsx';
import { Navigate } from 'react-router';
import { EntryScreen } from './EntryScreen.tsx';
import { FreezeCard, ListFreezeCard, useFreezeAfterShopping, useHasFreezeLines } from './FreezeCard.tsx';
import { StockScreen } from './StockScreen.tsx';

const slot: AppSlot = {
  id: 'stock',
  routes: [
    { path: 'stock', element: <StockScreen /> },
    { path: 'stock/enter/:place', element: <EntryScreen /> },
    // The star keeps the sub-paths inside this slot.
    { path: 'stock/*', element: <Navigate to="/stock" replace /> },
  ],
  nav: [{ to: '/stock', labelKey: 'stock.title', icon: stockIcon, order: 30, place: 'tab' }],
  panels: {
    WeekCard: [{ Component: FreezeCard, useHasContent: useHasFreezeLines }],
    ListHeader: [{ Component: ListFreezeCard, useHasContent: useFreezeAfterShopping }],
  },
};

export default slot;
