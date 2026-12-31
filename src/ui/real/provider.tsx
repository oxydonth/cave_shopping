// `PortProvider` of the release: the store is opened once, then the screens get the real port.
import { useEffect, useState, type ReactNode } from 'react';
import { t } from '../../i18n/index.ts';
import { Button, StateView } from '../base/index.ts';
import { PortProvider } from '../port.ts';
import type { Open } from './open.ts';
import { createRealPort, type Port } from './port.ts';

export function realProvider(open: Open) {
  // Outside the component: a store is opened once, however often React mounts.
  let opening: Promise<Port> | null = null;
  return function RealProvider({ children }: { children: ReactNode }) {
    const [port, setPort] = useState<Port | 'failed' | null>(null);
    useEffect(() => {
      opening ??= open().then((sync) => createRealPort(sync));
      opening.then(setPort, (error: unknown) => {
        console.error(error);
        setPort('failed');
      });
    }, []);
    // A new day makes a new list: when the app is opened, comes back, or stays open over midnight.
    useEffect(() => {
      if (!port || port === 'failed') return;
      const renew = () => void port.renew().catch((error: unknown) => console.error(error));
      const seen = () => {
        if (document.visibilityState === 'visible') renew();
      };
      renew();
      document.addEventListener('visibilitychange', seen);
      const timer = setInterval(renew, 60_000);
      return () => {
        document.removeEventListener('visibilitychange', seen);
        clearInterval(timer);
      };
    }, [port]);
    if (port === 'failed') {
      const again = <Button onClick={() => location.reload()}>{t('ui.common.again')}</Button>;
      return <StateView text={t('ui.common.openFailed')} action={again} />;
    }
    if (!port) return <StateView loading />;
    return <PortProvider port={port}>{children}</PortProvider>;
  };
}
