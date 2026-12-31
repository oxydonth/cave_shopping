import type { RouteObject } from 'react-router';
import { PortGate } from '../PortGate.tsx';
import { WeighScreen } from './WeighScreen.tsx';

export const routes: RouteObject[] = [
  {
    path: 'weigh/:batchId',
    element: (
      <PortGate titleKey="ui.weigh.title">
        <WeighScreen />
      </PortGate>
    ),
  },
];
