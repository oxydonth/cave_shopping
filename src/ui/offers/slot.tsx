import type { AppSlot } from '../../app/slot-types.ts';
import { Placeholder } from '../../app/Placeholder.tsx';

const slot: AppSlot = {
  id: 'offers',
  // The star keeps the sub-paths inside this slot.
  routes: [{ path: 'offers/*', element: <Placeholder titleKey="offers.title" /> }],
  // No tab while there is nothing behind it; the package that fills the page puts it back.
  nav: [],
};

export default slot;
