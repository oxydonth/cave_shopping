import { useContext } from 'react';
import { Link } from 'react-router';
import { t } from '../i18n/index.ts';
import { navEntries } from './Shell.tsx';
import { SlotsContext } from './slot-context.ts';

export function More() {
  const entries = navEntries(useContext(SlotsContext), 'more');
  return (
    <section>
      <h1>{t('app.more')}</h1>
      <ul className="more">
        {entries.map((entry) => (
          <li key={entry.to}>
            <Link to={entry.to}>
              {entry.icon}
              <span>{t(entry.labelKey)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
