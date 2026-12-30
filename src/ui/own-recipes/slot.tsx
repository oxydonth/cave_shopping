import type { AppSlot } from '../../app/slot-types.ts';
import { Placeholder } from '../../app/Placeholder.tsx';

const slot: AppSlot = {
  id: 'ownRecipes',
  routes: [{ path: 'own-recipes', element: <Placeholder titleKey="ownRecipes.title" /> }],
  nav: [],
};

export default slot;
