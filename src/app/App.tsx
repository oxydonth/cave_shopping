import { useEffect, useState } from 'react';
import { createHashRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { useLang } from '../i18n/lang.ts';
import { installTapGuard } from '../ui/base/tapGuard.ts';
import { buildRoutes } from './routes.tsx';
import { SlotsContext } from './slot-context.ts';
import type { AppSlot } from './slot-types.ts';
import { UpdateBanner } from './UpdateBanner.tsx';

function Screens({ slots }: { slots: AppSlot[] }) {
  const [router] = useState(() => createHashRouter(buildRoutes(slots)));
  return (
    <SlotsContext value={slots}>
      <UpdateBanner />
      <RouterProvider router={router} />
    </SlotsContext>
  );
}

export function App({ slots }: { slots: AppSlot[] }) {
  const lang = useLang();
  useEffect(() => installTapGuard(), []);
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'fa' ? 'rtl' : 'ltr';
    // Tests wait for this, not for page text, so that later screens do not break them.
    root.dataset.appReady = '';
  }, [lang]);
  return <Screens key={lang} slots={slots} />;
}
