import type { RouteObject } from 'react-router';
import { PortGate } from '../PortGate.tsx';
import { SwapScreen } from './SwapScreen.tsx';
import { WeekScreen } from './WeekScreen.tsx';

export const routes: RouteObject[] = [
  {
    path: 'week',
    element: (
      <PortGate titleKey="ui.week">
        <WeekScreen />
      </PortGate>
    ),
  },
  {
    path: 'week/swap',
    element: (
      <PortGate titleKey="ui.week">
        <SwapScreen />
      </PortGate>
    ),
  },
];
