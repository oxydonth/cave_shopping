import { useEffect, useLayoutEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { AppSlot } from '../../app/slot-types.ts';
import { activeShops } from '../offer-entry/shops.ts';
import { PortGate } from '../PortGate.tsx';
import { setBuilder, setShopChoice, useHasPort, usePort, useSnapshot, useToday } from '../port.ts';
import { begin } from './begin.ts';
import { acceptedOf, shopChoice } from './lines.ts';
import { ListTotal, RowPrice, SearchCard, useHasPrice, useHasSearch, useHasTotal } from './panels.tsx';
import { RecommendationScreen } from './RecommendationScreen.tsx';
import { clearSearch } from './search.ts';

/** Tells the list which shop and packs a food gets, and "Build a week" to compare the shops. */
function Wired({ children }: { children: ReactNode }) {
  const port = usePort();
  const today = useToday();
  const navigate = useNavigate();
  const shops = useSnapshot((s) => activeShops(s.shops).length);
  const isOut = useSnapshot((s) => s.sync.account === 'out');
  // Before any effect that lets the list be derived.
  useLayoutEffect(() => {
    const accepted = (planId: string) => {
      const row = port.getSnapshot().acceptedWeeks.get(planId);
      return row ? acceptedOf(row) : null;
    };
    setShopChoice(shopChoice(accepted, () => port.getSnapshot().ingredients));
    return () => setShopChoice(null);
  }, [port]);
  // A household without shops plans as before.
  useLayoutEffect(() => {
    if (shops === 0) return;
    setBuilder((week) => {
      begin(port, today, week);
      void navigate('/offers');
    });
    return () => setBuilder(null);
  }, [port, today, shops, navigate]);
  useEffect(() => {
    if (isOut) clearSearch();
  }, [isOut]);
  return children;
}

function OffersProvider({ children }: { children: ReactNode }) {
  return useHasPort() ? <Wired>{children}</Wired> : children;
}

const slot: AppSlot = {
  id: 'offers',
  routes: [
    {
      // The star keeps the sub-paths inside this slot.
      path: 'offers/*',
      element: (
        <PortGate titleKey="offers.title">
          <RecommendationScreen />
        </PortGate>
      ),
    },
  ],
  // The tab comes back once the shops can be chosen and the questions answered.
  nav: [],
  Provider: OffersProvider,
  panels: {
    WeekCard: [{ Component: SearchCard, useHasContent: useHasSearch }],
    ListHeader: [{ Component: ListTotal, useHasContent: useHasTotal }],
    ListItemExtras: [{ Component: RowPrice, useHasContent: useHasPrice }],
  },
};

export default slot;
