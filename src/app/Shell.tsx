import { useContext } from 'react';
import { NavLink, Outlet } from 'react-router';
import { t } from '../i18n/index.ts';
import { moreIcon } from './icons.tsx';
import { SlotsContext } from './slot-context.ts';
import type { AppSlot, NavEntry } from './slot-types.ts';

export function navEntries(slots: AppSlot[], place: NavEntry['place']): NavEntry[] {
  return slots
    .flatMap((slot) => slot.nav)
    .filter((entry) => entry.place === place)
    .sort((a, b) => a.order - b.order);
}

export function Shell() {
  const tabs = navEntries(useContext(SlotsContext), 'tab');
  return (
    <>
      <main>
        <Outlet />
      </main>
      <nav className="bar" aria-label={t('app.navigation')}>
        {tabs.map((entry) => (
          <NavLink key={entry.to} to={entry.to}>
            {entry.icon}
            <span>{t(entry.labelKey)}</span>
          </NavLink>
        ))}
        <NavLink to="/more">
          {moreIcon}
          <span>{t('app.more')}</span>
        </NavLink>
      </nav>
    </>
  );
}
