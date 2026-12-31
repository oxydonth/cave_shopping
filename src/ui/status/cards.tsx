// One card per state: what is so, what it means for the entries, and what to do.
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { t, tn } from '../../i18n/index.ts';
import { Button, Card, LinkButton } from '../base/index.ts';
import { findBatch } from '../model/recipeView.ts';
import { dishTitle, personName } from '../model/names.ts';
import { SIGN_IN_PATH, START_PATH } from '../paths.ts';
import { usePort, useSnapshot, type Reply } from '../port.ts';
import { forgetHere } from '../settings/leave.ts';
import { NotErased } from '../settings/NotErased.tsx';
import { PasswordField, RefusalNote, useRefusal } from '../settings/Reply.tsx';
import { useCopy } from '../settings/useCopy.ts';
import { markRead } from './read.ts';
import type { StateId } from './states.ts';
import styles from './status.module.css';
import { TwoPlans } from './TwoPlans.tsx';
import { UpdateNow } from './UpdateNow.tsx';

/** "3 changes are waiting on this phone": nothing is lost. */
function Unsent() {
  const unsent = useSnapshot((s) => s.sync.unsent);
  return unsent > 0 ? <p>{tn('ui.status.unsent', unsent)}</p> : null;
}

function CopyButton({ kind }: { kind: 'all' | 'own' }) {
  const { copy, busy, failed } = useCopy(kind);
  return (
    <>
      <Button disabled={busy} onClick={copy}>
        {t(kind === 'all' ? 'ui.settings.export' : 'ui.status.copyOwn')}
      </Button>
      {failed && (
        <p role="alert" className={styles.error}>
          {t('ui.settings.exportFailed')}
        </p>
      )}
    </>
  );
}

function StorageFull() {
  return (
    <Card title={t('ui.status.storageFull')}>
      <p>{t('ui.status.storageFullText')}</p>
      <p>{t('ui.status.storageFullHelp')}</p>
    </Card>
  );
}

function Upgrade() {
  return (
    <Card title={t('ui.status.upgrade')}>
      <p>{t('ui.status.upgradeText')}</p>
      <Unsent />
      <UpdateNow />
    </Card>
  );
}

/** The other phone deleted everything: this one keeps its copy until somebody erases it. */
function Reset() {
  const port = usePort();
  const navigate = useNavigate();
  const [state, setState] = useState<'open' | 'sure' | 'busy' | 'failed'>('open');
  const erase = async () => {
    setState('busy');
    try {
      if ((await port.signOut({ discardUnsent: true })) !== 'ok') return setState('failed');
    } catch {
      return setState('failed');
    }
    forgetHere();
    await navigate(START_PATH);
  };
  return (
    <Card title={t('ui.status.reset')}>
      <p>{t('ui.status.resetText')}</p>
      <CopyButton kind="all" />
      <CopyButton kind="own" />
      {state === 'open' ? (
        <Button variant="danger" onClick={() => setState('sure')}>
          {t('ui.status.erase')}
        </Button>
      ) : (
        <div className={styles.plan}>
          <p>{t('ui.status.eraseSure')}</p>
          <Button onClick={() => setState('open')} disabled={state === 'busy'}>
            {t('ui.status.eraseNo')}
          </Button>
          <Button variant="danger" onClick={() => void erase()} disabled={state === 'busy'}>
            {t('ui.status.eraseYes')}
          </Button>
          {state === 'failed' && <NotErased />}
        </div>
      )}
    </Card>
  );
}

function SignInCard() {
  const lapsed = useSnapshot((s) => s.sync.server !== 'noHousehold');
  return (
    <Card title={t('ui.status.signIn')}>
      <p>{t(lapsed ? 'ui.status.signInText' : 'ui.status.noHouseholdText')}</p>
      <Unsent />
      <LinkButton to={SIGN_IN_PATH}>{t('ui.start.signIn')}</LinkButton>
    </Card>
  );
}

/** Two answers of the same weight; both cannot be taken back, so both need the password. */
function WipeUnknown() {
  const port = usePort();
  const [password, setPassword] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'deleted' | 'old' | null>(null);
  const { refusal, refuse, left, waiting } = useRefusal();
  const settle = async (keep: 'deleted' | 'old') => {
    setTried(true);
    if (password === '' || busy || waiting) return;
    setBusy(true);
    let reply: Reply;
    try {
      reply = await port.settleWipe(password, keep);
    } catch {
      reply = 'offline';
    }
    setBusy(false);
    if (reply === 'ok') setDone(keep);
    else if (reply !== 'unsent') refuse(reply);
  };
  return (
    <Card title={t('ui.status.wipeUnknown')}>
      {done ? (
        <p role="status">{t(done === 'old' ? 'ui.status.wipeOld' : 'ui.status.wipeDeleted')}</p>
      ) : (
        <form noValidate className={styles.stack} onSubmit={(event) => event.preventDefault()}>
          <p>{t('ui.status.wipeText')}</p>
          <p>{t('ui.status.wipeUntil')}</p>
          <PasswordField
            label={t('ui.settings.passwordOwn')}
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
            error={tried && password === '' ? t('ui.settings.passwordMissing') : undefined}
          />
          <RefusalNote refusal={refusal} left={left} wrong={t('ui.settings.passwordWrong')} />
          <div className={styles.equal}>
            <Button disabled={busy || waiting} onClick={() => void settle('deleted')}>
              {t('ui.status.keepDeleted')}
            </Button>
            <Button disabled={busy || waiting} onClick={() => void settle('old')}>
              {t('ui.status.bringBack')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function WrongPerson() {
  const name = useSnapshot((s) => personName(s.profiles, s.me ?? ''));
  return (
    <Card title={t('ui.status.wrongPerson')}>
      <p>{t('ui.status.wrongPersonText', { name })}</p>
      <p>{t('ui.status.wrongPersonOwn')}</p>
      <CopyButton kind="own" />
    </Card>
  );
}

function Full() {
  return (
    <Card title={t('ui.status.full')}>
      <p>{t('ui.status.fullText')}</p>
      <Unsent />
    </Card>
  );
}

function Overruled() {
  const port = usePort();
  const s = useSnapshot((snapshot) => snapshot);
  const texts = s.sync.overruled.map((id) => {
    const recipe = s.recipes.get(findBatch(s.plans, id)?.batch.recipeId ?? '');
    return recipe ? t('ui.status.overruledDish', { dish: dishTitle(recipe) }) : t('ui.status.overruledText');
  });
  return (
    <Card title={t('ui.status.overruled')}>
      {[...new Set(texts)].map((text) => (
        <p key={text}>{text}</p>
      ))}
      <Button onClick={() => markRead(port, s.sync.overruled)}>{t('ui.status.understood')}</Button>
    </Card>
  );
}

function Rejected() {
  const rejected = useSnapshot((s) => s.sync.rejected);
  return (
    <Card title={tn('ui.status.rejected', rejected)}>
      <p>{t('ui.status.rejectedText')}</p>
    </Card>
  );
}

function Connection({ server }: { server: 'offline' | 'unreachable' }) {
  const unsent = useSnapshot((s) => s.sync.unsent);
  return (
    <Card title={t(`ui.common.${server}`)}>
      {unsent > 0 ? <Unsent /> : <p>{t('ui.common.unreachableText')}</p>}
      {server === 'unreachable' && <p>{t('ui.common.unreachableHint')}</p>}
    </Card>
  );
}

export const CARDS: Record<StateId, () => ReactNode> = {
  storageFull: StorageFull,
  upgrade: Upgrade,
  reset: Reset,
  signIn: SignInCard,
  wipeUnknown: WipeUnknown,
  wrongPerson: WrongPerson,
  full: Full,
  overruled: Overruled,
  twoPlans: TwoPlans,
  offline: () => <Connection server="offline" />,
  unreachable: () => <Connection server="unreachable" />,
  rejected: Rejected,
  listOutOfDate: () => (
    <Card title={t('ui.status.listOutOfDate')}>
      <p>{t('ui.status.listOutOfDateText')}</p>
    </Card>
  ),
  restored: () => (
    <Card title={t('ui.common.restored')}>
      <p>{t('ui.status.restoredText')}</p>
    </Card>
  ),
};
