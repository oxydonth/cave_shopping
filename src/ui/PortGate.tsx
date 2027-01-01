import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Placeholder } from '../app/Placeholder.tsx';
import type { MessageKey } from '../i18n/index.ts';
import { EatOutHost } from './eating-out/index.ts';
import { START_PATH } from './paths.ts';
import { accountPath } from './settings/paths.ts';
import { useHasPort, usePort, useSnapshot } from './port.ts';
import { followServer } from './status/held.ts';

/**
 * To the first start: signed out, "I am…" still open, or not everything has arrived yet, as a
 * page would take what is missing for "none". A lapsed sign-in stays, if there is something to show.
 */
function Started({ children }: { children: ReactNode }) {
  const port = usePort();
  // By visit: a page that was on its way here meanwhile is sent on as well.
  const { pathname, key } = useLocation();
  useEffect(() => followServer(port), [port]);
  const missing = useSnapshot(
    ({ sync, me }) =>
      sync.lastSync === null || (sync.account !== 'signInAgain' && (sync.account === 'out' || me === null)),
  );
  // Whoever cannot or will not wait may still empty this phone.
  const leaves = useSnapshot(({ sync }) => sync.account !== 'out') && pathname === accountPath('sign-out');
  return missing && !leaves && pathname !== START_PATH ? (
    <Navigate key={key} to={START_PATH} replace />
  ) : (
    children
  );
}

/** Every route is wrapped in this: without a port there is nothing to show but the title. */
export function PortGate({
  titleKey,
  without,
  children,
}: {
  titleKey: MessageKey;
  /** What the release shows below the title all the same. */
  without?: ReactNode;
  children: ReactNode;
}) {
  if (useHasPort())
    return (
      <Started>
        {children}
        <EatOutHost />
      </Started>
    );
  return (
    <>
      <Placeholder titleKey={titleKey} />
      {without}
    </>
  );
}
