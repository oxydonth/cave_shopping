import type { RouteObject } from 'react-router';
import { PortGate } from '../PortGate.tsx';
import { ListScreen } from './ListScreen.tsx';

export const routes: RouteObject[] = [
  {
    path: 'list',
    element: (
      <PortGate titleKey="ui.list">
        <ListScreen />
      </PortGate>
    ),
  },
];
