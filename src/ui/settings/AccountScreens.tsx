// Password, signing out and deleting everything: the pages that need the home server.
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { t } from '../../i18n/index.ts';
import { Button, Card, hideBar, LinkButton, Screen, showBar } from '../base/index.ts';
import { SIGN_IN_PATH, START_PATH, statusPath } from '../paths.ts';
import { usePort, useSnapshot, type Reply } from '../port.ts';
import { roundOver, useHeldSync } from '../status/held.ts';
import { SETTINGS_PATH } from './paths.ts';
import { forgetHere } from './leave.ts';
import { whatIsLeft } from './left.ts';
import { NotErased } from './NotErased.tsx';
import { Copies, Facts, Help } from './OnlyHere.tsx';
import { newPasswordError, PasswordField, RefusalNote, useRefusal } from './Reply.tsx';
import styles from './settings.module.css';
import { useCopy } from './useCopy.ts';

/** The reply, with "offline" for a call that broke off. */
const ask = async (call: () => Promise<Reply>): Promise<Reply> => {
  try {
    return await call();
  } catch {
    return 'offline';
  }
};

export function PasswordScreen() {
  const port = usePort();
  const navigate = useNavigate();
  const form = useId();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const { refusal, refuse, left, waiting } = useRefusal();

  const submit = async () => {
    setTried(true);
    if (current === '' || newPasswordError(next) || busy || waiting) return;
    setBusy(true);
    const reply = await ask(() => port.changePassword(current, next));
    setBusy(false);
    if (reply === 'ok') {
      showBar({ message: t('ui.settings.passwordChanged') });
      await navigate(SETTINGS_PATH);
    } else if (reply !== 'unsent') refuse(reply);
  };

  return (
    <Screen
      title={t('ui.settings.password')}
      back={SETTINGS_PATH}
      actions={
        <Button variant="main" type="submit" form={form} disabled={busy || waiting}>
          {t('ui.settings.passwordChange')}
        </Button>
      }
    >
      <form
        id={form}
        noValidate
        className={styles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <PasswordField
          label={t('ui.settings.passwordNow')}
          autoComplete="current-password"
          value={current}
          onChange={setCurrent}
          error={tried && current === '' ? t('ui.settings.passwordMissing') : undefined}
        />
        <PasswordField
          label={t('ui.settings.passwordNew')}
          hint={t('ui.settings.passwordNewHint')}
          autoComplete="new-password"
          value={next}
          onChange={setNext}
          error={tried ? newPasswordError(next) : undefined}
        />
        <RefusalNote refusal={refusal} left={left} wrong={t('ui.settings.passwordWrong')} />
      </form>
    </Screen>
  );
}

/** Empties this phone. Wherever it may hold the last copy of something, it says of what,
    offers the copies first and asks a second time. */
export function SignOutScreen() {
  const port = usePort();
  const navigate = useNavigate();
  const all = useCopy('all');
  const own = useCopy('own');
  const [state, setState] = useState<'open' | 'busy' | 'ask' | 'erasing' | 'askFailed' | 'failed'>('open');
  const { refusal, refuse, left: wait, waiting } = useRefusal();
  const asking = state === 'ask' || state === 'erasing' || state === 'askFailed';
  const held = whatIsLeft(useHeldSync());
  const sync = useSnapshot((s) => s.sync);
  // Asked because the server gave no answer in time: then "all is there" is not known.
  const left = asking && !held.last ? whatIsLeft(sync) : held;

  const signOut = async (discardUnsent: boolean) => {
    let reply: Reply;
    try {
      reply = await port.signOut({ discardUnsent });
    } catch {
      // Never the network, which a sign-out does not wait for: the entries could not be erased.
      return setState(discardUnsent ? 'askFailed' : 'failed');
    }
    if (reply === 'ok') {
      forgetHere();
      await navigate(START_PATH);
      return;
    }
    setState(reply === 'unsent' || discardUnsent ? 'ask' : 'open');
    if (reply !== 'unsent') refuse(reply);
  };

  const start = async () => {
    refuse(null);
    setState('busy');
    // Decided by what is so now, not by what the page said when it was opened.
    await roundOver(port);
    const { sync } = port.getSnapshot();
    const now = whatIsLeft(sync);
    // Sending the rest first is worth a try only if nothing else is left here.
    const sends = sync.unsent > 0 && now.help === 'wait' && sync.server !== 'syncing';
    if (now.last && !sends) return setState('ask');
    await signOut(false);
  };

  const facts = left.last ? <Facts left={left} /> : <p>{t('ui.settings.signOutText')}</p>;
  // A question of its own, where an impatient second tap hits nothing that loses anything.
  if (asking) {
    const complete = all.saved && own.saved;
    return (
      <Screen
        key="ask"
        title={t('ui.settings.signOutAsk')}
        back={SETTINGS_PATH}
        actions={
          <LinkButton variant="main" to={SETTINGS_PATH}>
            {t('ui.settings.signOutStay')}
          </LinkButton>
        }
      >
        <div className={styles.stack}>
          {facts}
          {left.last && !complete && <p className={styles.error}>{t('ui.settings.left.gone')}</p>}
          <Copies all={all} own={own} />
          {left.last && <Help left={left} />}
          <Button
            variant="danger"
            disabled={state === 'erasing'}
            onClick={() => {
              refuse(null);
              setState('erasing');
              void signOut(true);
            }}
          >
            {t('ui.settings.signOutLose')}
          </Button>
          {state === 'askFailed' && <NotErased />}
          <RefusalNote refusal={refusal} left={wait} wrong={t('ui.settings.notSaved')} />
        </div>
      </Screen>
    );
  }
  return (
    <Screen
      key="open"
      title={t('ui.settings.signOut')}
      back={SETTINGS_PATH}
      actions={
        <Button variant="main" disabled={state === 'busy' || waiting} onClick={() => void start()}>
          {t('ui.settings.signOut')}
        </Button>
      }
    >
      <div className={styles.stack}>
        {facts}
        {left.last && (
          <>
            <p>{t('ui.settings.left.first')}</p>
            <Copies all={all} own={own} />
            <Help left={left} />
          </>
        )}
        <p role="status">{state === 'busy' && t('ui.settings.signOutBusy')}</p>
        {state === 'failed' && <NotErased />}
        <RefusalNote refusal={refusal} left={wait} wrong={t('ui.settings.notSaved')} />
      </div>
    </Screen>
  );
}

/** Nothing can be deleted on the server from here: what is so, and where to go on. */
function NoDelete({ text, to, label }: { text: string; to: string; label: string }) {
  return (
    <Screen title={t('ui.settings.delete')} back={SETTINGS_PATH}>
      <div className={styles.stack}>
        <p>{text}</p>
        <LinkButton to={to}>{label}</LinkButton>
      </div>
    </Screen>
  );
}

export function DeleteScreen() {
  const port = usePort();
  const navigate = useNavigate();
  const form = useId();
  const [sure, setSure] = useState(false);
  const here = whatIsLeft(useHeldSync());
  const all = useCopy('all');
  const mine = useCopy('own');
  const copying = all.busy || mine.busy;
  const noCopy = all.failed || mine.failed;
  const [askingCopy, setAskingCopy] = useState(false);
  const [own, setOwn] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notErased, setNotErased] = useState(false);
  const { refusal, refuse, left, waiting } = useRefusal();

  // "Undo" of an earlier change must not stand beside a step that has none.
  useEffect(hideBar, []);

  const submit = async () => {
    setTried(true);
    if (own === '' || busy || waiting) return;
    setBusy(true);
    setNotErased(false);
    let reply: Reply | null = null;
    try {
      reply = await port.deleteAll(own);
    } catch {
      // Without the server it answers "offline": what breaks off is erasing this phone.
      setNotErased(true);
    }
    setBusy(false);
    if (reply === null) return;
    if (reply === 'ok') {
      forgetHere();
      await navigate(START_PATH);
    } else if (reply !== 'unsent') refuse(reply);
  };

  if (here.server === 'nothing')
    return (
      <NoDelete text={t('ui.settings.deleteDone')} to={statusPath('settings')} label={t('ui.status.erase')} />
    );
  if (here.help === 'signIn')
    return <NoDelete text={t('ui.settings.deleteSignIn')} to={SIGN_IN_PATH} label={t('ui.start.signIn')} />;
  return (
    <Screen
      key={String(sure)}
      title={sure ? t('ui.settings.deleteSure') : t('ui.settings.delete')}
      back={SETTINGS_PATH}
      actions={
        sure ? (
          <Button variant="danger" type="submit" form={form} disabled={busy || waiting}>
            {t('ui.settings.deleteNow')}
          </Button>
        ) : (
          <Button disabled={copying} onClick={() => (noCopy ? setAskingCopy(true) : setSure(true))}>
            {t('ui.settings.deleteNext')}
          </Button>
        )
      }
    >
      {sure ? (
        <form
          id={form}
          noValidate
          className={styles.stack}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p>{t('ui.settings.deleteForBoth')}</p>
          <PasswordField
            label={t('ui.settings.passwordOwn')}
            autoComplete="current-password"
            value={own}
            onChange={setOwn}
            error={tried && own === '' ? t('ui.settings.passwordMissing') : undefined}
          />
          {notErased && <NotErased deleting />}
          <RefusalNote refusal={refusal} left={left} wrong={t('ui.settings.passwordWrong')} />
        </form>
      ) : (
        <div className={styles.stack}>
          <p>{t('ui.settings.deleteWhat')}</p>
          <p>{t('ui.settings.deleteWhen')}</p>
          <p>{t('ui.settings.deleteExport')}</p>
          {here.last && <Facts left={here} />}
          <Copies all={all} own={mine} />
          {noCopy && askingCopy && (
            <Card title={t('ui.settings.deleteNoCopy')}>
              <Button onClick={() => [all, mine].filter((c) => c.failed).forEach((c) => c.copy())}>
                {t('ui.settings.exportAgain')}
              </Button>
              <Button variant="danger" onClick={() => setSure(true)}>
                {t('ui.settings.deleteWithout')}
              </Button>
            </Card>
          )}
          <p>{t('ui.settings.deleteCopies')}</p>
        </div>
      )}
    </Screen>
  );
}
