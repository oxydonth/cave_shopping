import type { AppSlot } from '../../app/slot-types.ts';
import { Placeholder } from '../../app/Placeholder.tsx';

const slot: AppSlot = {
  id: 'progress',
  routes: [
    { path: 'progress/weight', element: <Placeholder titleKey="progress.weight" /> },
    { path: 'progress/ratings', element: <Placeholder titleKey="progress.ratings" /> },
    { path: 'progress/budget', element: <Placeholder titleKey="progress.budget" /> },
  ],
  nav: [],
};

export default slot;
