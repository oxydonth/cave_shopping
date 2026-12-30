import type { AppSlot } from '../app/slot-types.ts';
import { Placeholder } from '../app/Placeholder.tsx';

const slot: AppSlot = {
  id: 'sync',
  routes: [{ path: 'account', element: <Placeholder titleKey="sync.account" /> }],
  nav: [],
};

export default slot;
