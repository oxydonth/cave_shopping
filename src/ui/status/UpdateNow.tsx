import { useState } from 'react';
import { updateNow } from '../../app/UpdateBanner.tsx';
import { t } from '../../i18n/index.ts';
import { Button, Screen } from '../base/index.ts';

type State = 'idle' | 'busy' | 'none' | 'unreachable';

export function useUpdate() {
  const [state, setState] = useState<State>('idle');
  const update = async () => {
    setState('busy');
    const found = await updateNow();
    // Otherwise the app loads again.
    if (found !== 'reload') setState(found);
  };
  return { state, update: () => void update() };
}

const NoUpdate = ({ state }: { state: State }) => (
  <p role="status">
    {state === 'none' && t('ui.status.updateNone')}
    {state === 'unreachable' && t('ui.status.updateUnreachable')}
  </p>
);

const UpdateButton = ({ state, update }: ReturnType<typeof useUpdate>) => (
  <Button variant="main" disabled={state === 'busy'} onClick={update}>
    {t(state === 'busy' ? 'ui.status.updating' : 'ui.status.updateNow')}
  </Button>
);

/** Below the button, so that it stays where it was tapped. */
export const UpdateNow = (props: ReturnType<typeof useUpdate>) => (
  <>
    <UpdateButton {...props} />
    <NoUpdate state={props.state} />
  </>
);

/** In place of signing in: a newer app has the entries, and this one shows nothing of them. */
export function UpdateFirst() {
  const update = useUpdate();
  return (
    <Screen title={t('ui.status.upgrade')} actions={<UpdateButton {...update} />}>
      <p>{t('ui.status.upgradeSignedOut')}</p>
      <NoUpdate state={update.state} />
    </Screen>
  );
}
