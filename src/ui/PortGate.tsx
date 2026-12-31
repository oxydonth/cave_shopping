import type { ReactNode } from 'react';
import { Placeholder } from '../app/Placeholder.tsx';
import type { MessageKey } from '../i18n/index.ts';
import { useHasPort } from './port.ts';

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
  if (useHasPort()) return children;
  return (
    <>
      <Placeholder titleKey={titleKey} />
      {without}
    </>
  );
}
