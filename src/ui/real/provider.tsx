// `PortProvider` of the release: the store is opened once, then the screens get the real port.
import { useEffect, useState, type ReactNode } from 'react';
import { t } from '../../i18n/index.ts';
import { Button, StateView } from '../base/index.ts';
import { PortProvider, type AppPort } from '../port.ts';
import type { Open } from './open.ts';
import { createRealPort } from './port.ts';

export function realProvider(open: Open) {
  // Outside the component: a store is opened once, however often React mounts.
  let opening: Promise<AppPort> | null = null;
  return function RealProvider({ children }: { children: ReactNode }) {
    const [port, setPort] = useState<AppPort | 'failed' | null>(null);
    useEffect(() => {
      opening ??= open().then((sync) => createRealPort(sync));
      opening.then(setPort, (error: unknown) => {
        console.error(error);
        setPort('failed');
      });
    }, []);
    if (port === 'failed') {
      const again = <Button onClick={() => location.reload()}>{t('ui.common.again')}</Button>;
      return <StateView text={t('ui.common.openFailed')} action={again} />;
    }
    if (!port) return <StateView loading />;
    return <PortProvider port={port}>{children}</PortProvider>;
  };
}
