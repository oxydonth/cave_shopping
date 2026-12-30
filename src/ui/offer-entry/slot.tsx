import type { AppSlot } from '../../app/slot-types.ts';
import { Placeholder } from '../../app/Placeholder.tsx';

const slot: AppSlot = {
  id: 'offerEntry',
  routes: [{ path: 'offer-entry', element: <Placeholder titleKey="offerEntry.title" /> }],
  nav: [],
};

export default slot;
