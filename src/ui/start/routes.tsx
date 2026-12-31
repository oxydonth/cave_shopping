import type { RouteObject } from 'react-router';
import { PortGate } from '../PortGate.tsx';
import { StartScreen } from './StartScreen.tsx';

export const routes: RouteObject[] = [
  {
    path: 'start',
    element: (
      <PortGate titleKey="ui.start.title">
        <StartScreen />
      </PortGate>
    ),
  },
];
