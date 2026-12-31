import type { RouteObject } from 'react-router';
import { PortGate } from '../PortGate.tsx';
import { StatusScreen } from './StatusScreen.tsx';

export const routes: RouteObject[] = [
  {
    path: 'status',
    element: (
      <PortGate titleKey="ui.status">
        <StatusScreen />
      </PortGate>
    ),
  },
];
