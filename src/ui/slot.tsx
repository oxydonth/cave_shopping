import type { AppSlot } from '../app/slot-types.ts';
import { listIcon, settingsIcon, weekIcon } from '../app/icons.tsx';
import { Placeholder } from '../app/Placeholder.tsx';
import { attribution } from '../data/ingredients/attribution.ts';

const slot: AppSlot = {
  id: 'ui',
  routes: [
    { path: 'week', element: <Placeholder titleKey="ui.week" /> },
    { path: 'list', element: <Placeholder titleKey="ui.list" /> },
    {
      path: 'settings',
      // Until WP6's About screen: the licence of the food values wants its source named.
      element: (
        <>
          <Placeholder titleKey="ui.settings" />
          <p>{attribution}</p>
        </>
      ),
    },
  ],
  nav: [
    { to: '/week', labelKey: 'ui.week', icon: weekIcon, order: 10, place: 'tab' },
    { to: '/list', labelKey: 'ui.list', icon: listIcon, order: 20, place: 'tab' },
    { to: '/settings', labelKey: 'ui.settings', icon: settingsIcon, order: 90, place: 'more' },
  ],
};

export default slot;
