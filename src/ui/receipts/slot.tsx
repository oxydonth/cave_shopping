import type { AppSlot } from '../../app/slot-types.ts';
import { Placeholder } from '../../app/Placeholder.tsx';

const slot: AppSlot = {
  id: 'receipts',
  routes: [{ path: 'receipts', element: <Placeholder titleKey="receipts.title" /> }],
  nav: [],
};

export default slot;
