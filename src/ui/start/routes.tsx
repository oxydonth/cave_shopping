import type { RouteObject } from 'react-router';
import { PortGate } from '../PortGate.tsx';
import { StartScreen } from './StartScreen.tsx';

const element = (
  <PortGate titleKey="ui.start.title">
    <StartScreen />
  </PortGate>
);

export const routes: RouteObject[] = [
  { path: 'start', element },
  { path: 'start/:step', element },
  { path: 'start/:step/:person', element },
];
