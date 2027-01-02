import { useEffect, useLayoutEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { AppSlot } from '../../app/slot-types.ts';
import { offersIcon } from '../../app/icons.tsx';
import { activeShops } from '../offer-entry/shops.ts';
import { PortGate } from '../PortGate.tsx';
import { setBuilder, setShopChoice, useHasPort, usePort, useSnapshot, useToday } from '../port.ts';
import { begin } from './begin.ts';
import { acceptedOf, isDisowned, shopChoice } from './lines.ts';
import {
  ListTotal,
  RowOffer,
  RowPrice,
  SearchCard,
  useHasOffer,
  useHasPrice,
  useHasSearch,
  useHasTotal,
} from './panels.tsx';
import { priceBook } from './prices.ts';
import { QuestionsScreen } from './QuestionsScreen.tsx';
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
    const disowned = (offerId: string, ingredientId: string) =>
      isDisowned(priceBook(port.getSnapshot(), today).matches, offerId, ingredientId);
    setShopChoice(shopChoice(accepted, () => port.getSnapshot().ingredients, disowned));
    return () => setShopChoice(null);
  }, [port, today]);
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
      path: 'offers/questions',
      element: (
        <PortGate titleKey="offers.questions">
          <QuestionsScreen />
        </PortGate>
      ),
    },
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
  nav: [{ to: '/offers', labelKey: 'offers.title', icon: offersIcon, order: 40, place: 'tab' }],
  Provider: OffersProvider,
  panels: {
    WeekCard: [{ Component: SearchCard, useHasContent: useHasSearch }],
    ListHeader: [{ Component: ListTotal, useHasContent: useHasTotal }],
    ListItemExtras: [{ Component: RowPrice, useHasContent: useHasPrice }],
    ListItemMenu: [{ Component: RowOffer, useHasContent: useHasOffer }],
  },
};

export default slot;
