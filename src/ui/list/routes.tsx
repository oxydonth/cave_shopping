import type { RouteObject } from 'react-router';
import { deriveAll, writeList } from '../model/deriveList.ts';
import { PortGate } from '../PortGate.tsx';
import { getShopChoice, setListWriter } from '../port.ts';
import { ListScreen } from './ListScreen.tsx';

// The port derives the list after every change, whichever screen made it.
setListWriter((tx, s, today) =>
  writeList(tx, deriveAll(s, s.stock, s.recipes, s.ingredients, today, getShopChoice())),
);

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
