// An update waits until a person asks for it: a reload must not interrupt
// shopping or cooking.
import { useRegisterSW } from 'virtual:pwa-register/react';
import { t } from '../i18n/index.ts';

const HOUR = 3_600_000;
const watched = new WeakSet<ServiceWorkerRegistration>();

function watch(registration: ServiceWorkerRegistration) {
  if (watched.has(registration)) return;
  watched.add(registration);
  // Offline, the check fails; the next one comes anyway.
  const check = () => void registration.update().catch(() => {});
  setInterval(check, HOUR);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
}

export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (registration) watch(registration);
    },
  });
  if (!needRefresh) return null;
  return (
    <div className="update" role="status">
      <span>{t('app.updateAvailable')}</span>
      <button type="button" onClick={() => void updateServiceWorker(true)}>
        {t('app.reload')}
      </button>
      <button type="button" onClick={() => setNeedRefresh(false)}>
        {t('app.later')}
      </button>
    </div>
  );
}
