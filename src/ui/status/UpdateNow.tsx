import { useState } from 'react';
import { updateNow } from '../../app/UpdateBanner.tsx';
import { t } from '../../i18n/index.ts';
import { Button, Screen } from '../base/index.ts';

export function UpdateNow() {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="main"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void updateNow();
      }}
    >
      {t(busy ? 'ui.status.updating' : 'ui.status.updateNow')}
    </Button>
  );
}

/** In place of signing in: a newer app has the entries, and this one shows nothing of them. */
export function UpdateFirst() {
  return (
    <Screen title={t('ui.status.upgrade')} actions={<UpdateNow />}>
      <p>{t('ui.status.upgradeSignedOut')}</p>
    </Screen>
  );
}
