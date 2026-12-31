import type { RouteObject } from 'react-router';
import { PortGate } from '../PortGate.tsx';
import { CookScreen } from './CookScreen.tsx';
import { RecipeScreen } from './RecipeScreen.tsx';

export const routes: RouteObject[] = [
  {
    path: 'recipe/:id',
    element: (
      <PortGate titleKey="ui.recipe.title">
        <RecipeScreen />
      </PortGate>
    ),
  },
  {
    path: 'cook/:batchId',
    element: (
      <PortGate titleKey="ui.recipe.title">
        <CookScreen />
      </PortGate>
    ),
  },
];
