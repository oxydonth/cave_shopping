import type { RouteObject } from 'react-router';
import { attribution } from '../../data/ingredients/attribution.ts';
import { PortGate } from '../PortGate.tsx';
import { SettingsScreen } from './SettingsScreen.tsx';

export const routes: RouteObject[] = [
  {
    path: 'settings',
    element: (
      <PortGate titleKey="ui.settings" without={<p>{attribution}</p>}>
        <SettingsScreen />
      </PortGate>
    ),
  },
];
