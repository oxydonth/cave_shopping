import type { AppSlot } from '../../app/slot-types.ts';
import { Placeholder } from '../../app/Placeholder.tsx';
import { PortGate } from '../PortGate.tsx';
import { ShopsScreen, ShopsSetting } from './SourceSettings.tsx';

const slot: AppSlot = {
  id: 'offerEntry',
  routes: [
    { path: 'offer-entry', element: <Placeholder titleKey="offerEntry.title" /> },
    {
      path: 'offer-entry/shops',
      element: (
        <PortGate titleKey="offerEntry.shops">
          <ShopsScreen />
        </PortGate>
      ),
    },
  ],
  nav: [],
  panels: { SettingsSection: [{ Component: ShopsSetting }] },
};

export default slot;
