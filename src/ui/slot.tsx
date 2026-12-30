import type { AppSlot } from '../app/slot-types.ts';
import { listIcon, settingsIcon, weekIcon } from '../app/icons.tsx';
import { Placeholder } from '../app/Placeholder.tsx';

const slot: AppSlot = {
  id: 'ui',
  routes: [
    { path: 'week', element: <Placeholder titleKey="ui.week" /> },
    { path: 'list', element: <Placeholder titleKey="ui.list" /> },
    { path: 'settings', element: <Placeholder titleKey="ui.settings" /> },
  ],
  nav: [
    { to: '/week', labelKey: 'ui.week', icon: weekIcon, order: 10, place: 'tab' },
    { to: '/list', labelKey: 'ui.list', icon: listIcon, order: 20, place: 'tab' },
    { to: '/settings', labelKey: 'ui.settings', icon: settingsIcon, order: 90, place: 'more' },
  ],
};

export default slot;
