import type { ReactNode } from 'react';
import type { RouteObject } from 'react-router';
import { attribution } from '../../data/ingredients/attribution.ts';
import { pricesAttribution } from '../../prices/open/attribution.ts';
import { PortGate } from '../PortGate.tsx';
import { DeleteScreen, PasswordScreen, SignOutScreen } from './AccountScreens.tsx';
import { HouseholdScreen } from './HouseholdScreen.tsx';
import { PersonScreen, PersonTopicScreen } from './PersonScreen.tsx';
import { SettingsScreen } from './SettingsScreen.tsx';

const gated = (screen: ReactNode) => <PortGate titleKey="ui.settings">{screen}</PortGate>;

export const routes: RouteObject[] = [
  {
    path: 'settings',
    element: (
      <PortGate
        titleKey="ui.settings"
        without={
          <>
            <p>{attribution}</p>
            <p>{pricesAttribution}</p>
          </>
        }
      >
        <SettingsScreen />
      </PortGate>
    ),
  },
  { path: 'settings/person/:id', element: gated(<PersonScreen />) },
  { path: 'settings/person/:id/:topic', element: gated(<PersonTopicScreen />) },
  { path: 'settings/household/:topic', element: gated(<HouseholdScreen />) },
  { path: 'settings/account/password', element: gated(<PasswordScreen />) },
  { path: 'settings/account/sign-out', element: gated(<SignOutScreen />) },
  { path: 'settings/account/delete', element: gated(<DeleteScreen />) },
];
