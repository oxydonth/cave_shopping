import type { RouteObject } from 'react-router';
import { PortGate } from '../PortGate.tsx';
import { FoodsScreen } from './FoodsScreen.tsx';

export const routes: RouteObject[] = [
  {
    path: 'settings/foods',
    element: (
      <PortGate titleKey="ui.foods.title">
        <FoodsScreen />
      </PortGate>
    ),
  },
];
