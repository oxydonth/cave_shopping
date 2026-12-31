// Each folder lists its routes in its own routes.tsx.
import { listIcon, settingsIcon, statusIcon, weekIcon } from '../app/icons.tsx';
import type { AppSlot } from '../app/slot-types.ts';
import './base/tokens.css';
import { routes as foods } from './foods/routes.tsx';
import { routes as list } from './list/routes.tsx';
import { open } from './real/open.ts';
import { realProvider } from './real/provider.tsx';
import { routes as recipe } from './recipe/routes.tsx';
import { routes as settings } from './settings/routes.tsx';
import { routes as start } from './start/routes.tsx';
import { routes as status } from './status/routes.tsx';
import { routes as week } from './week/routes.tsx';
import { routes as weigh } from './weigh/routes.tsx';

const slot: AppSlot = {
  id: 'ui',
  // The release has no port until `real/open.ts` says where the data is.
  ...(open && { Provider: realProvider(open) }),
  routes: [...week, ...list, ...recipe, ...weigh, ...settings, ...foods, ...start, ...status],
  nav: [
    { to: '/week', labelKey: 'ui.week', icon: weekIcon, order: 10, place: 'tab' },
    { to: '/list', labelKey: 'ui.list', icon: listIcon, order: 20, place: 'tab' },
    { to: '/settings', labelKey: 'ui.settings', icon: settingsIcon, order: 90, place: 'more' },
    { to: '/status', labelKey: 'ui.status', icon: statusIcon, order: 95, place: 'more' },
  ],
};

export default slot;
