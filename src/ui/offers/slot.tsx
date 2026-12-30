import type { AppSlot } from '../../app/slot-types.ts';
import { offersIcon } from '../../app/icons.tsx';
import { Placeholder } from '../../app/Placeholder.tsx';

const slot: AppSlot = {
  id: 'offers',
  // The star keeps the sub-paths inside this slot.
  routes: [{ path: 'offers/*', element: <Placeholder titleKey="offers.title" /> }],
  nav: [{ to: '/offers', labelKey: 'offers.title', icon: offersIcon, order: 40, place: 'tab' }],
};

export default slot;
