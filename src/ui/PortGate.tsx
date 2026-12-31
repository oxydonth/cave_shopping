import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Placeholder } from '../app/Placeholder.tsx';
import type { MessageKey } from '../i18n/index.ts';
import { EatOutHost } from './eating-out/index.ts';
import { START_PATH } from './paths.ts';
import { useHasPort, usePort, useSnapshot } from './port.ts';
import { followServer } from './status/held.ts';

/** Signed out, or "I am…" still open: to the first start. A lapsed sign-in stays. */
function Started({ children }: { children: ReactNode }) {
  const port = usePort();
  useEffect(() => followServer(port), [port]);
  const missing = useSnapshot(
    ({ sync, me }) => sync.account !== 'signInAgain' && (sync.account === 'out' || me === null),
  );
  const { pathname } = useLocation();
  return missing && pathname !== START_PATH ? <Navigate to={START_PATH} replace /> : children;
}

/** Every route is wrapped in this: the release build has no port yet. */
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
