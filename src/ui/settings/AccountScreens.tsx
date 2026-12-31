// Password, signing out and deleting everything: the pages that need the home server.
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { t, tn } from '../../i18n/index.ts';
import { Button, Card, hideBar, LinkButton, Screen, showBar } from '../base/index.ts';
import { START_PATH } from '../paths.ts';
import { usePort, useSnapshot, type Reply } from '../port.ts';
import { SETTINGS_PATH } from './paths.ts';
import { forgetHere } from './leave.ts';
import { NotErased } from './NotErased.tsx';
import { PasswordField, RefusalNote, useRefusal } from './Reply.tsx';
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
    if (current === '' || next === '' || busy || waiting) return;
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
          error={tried && next === '' ? t('ui.settings.passwordMissing') : undefined}
        />
        <RefusalNote refusal={refusal} left={left} wrong={t('ui.settings.passwordWrong')} />
      </form>
    </Screen>
  );
}

export function SignOutScreen() {
  const port = usePort();
  const navigate = useNavigate();
  const unsent = useSnapshot((s) => s.sync.unsent);
  const [state, setState] = useState<'open' | 'busy' | 'unsent' | 'notErased'>('open');
  const { refusal, refuse, left, waiting } = useRefusal();

  const signOut = async (discardUnsent: boolean) => {
    refuse(null);
    setState('busy');
    let reply: Reply;
    try {
      reply = await port.signOut({ discardUnsent });
    } catch {
      // Never the network, which a sign-out does not wait for: the entries could not be erased.
      return setState('notErased');
    }
    if (reply === 'ok') {
      forgetHere();
      await navigate(START_PATH);
      return;
    }
    setState(reply === 'unsent' ? 'unsent' : 'open');
    if (reply !== 'unsent') refuse(reply);
  };

  // A question of its own, where an impatient second tap hits nothing that loses anything.
  if (state === 'unsent') {
    return (
      <Screen
        key="unsent"
        title={t('ui.settings.signOutAsk')}
        back={SETTINGS_PATH}
        actions={
          <LinkButton variant="main" to={SETTINGS_PATH}>
            {t('ui.settings.signOutStay')}
          </LinkButton>
        }
      >
        <div className={styles.stack}>
          <p role="alert" className={styles.error}>
            {unsent > 0 ? tn('ui.settings.signOutUnsent', unsent) : t('ui.settings.signOutUnsentSome')}
          </p>
          <p>{t('ui.settings.signOutWait')}</p>
          <Button variant="danger" onClick={() => void signOut(true)}>
            {t('ui.settings.signOutLose')}
          </Button>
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
        <Button variant="main" disabled={state === 'busy' || waiting} onClick={() => void signOut(false)}>
          {t('ui.settings.signOut')}
        </Button>
      }
    >
      <div className={styles.stack}>
        <p>{t('ui.settings.signOutText')}</p>
        <p role="status">{state === 'busy' && t('ui.settings.signOutBusy')}</p>
        {state === 'notErased' && <NotErased />}
        <RefusalNote refusal={refusal} left={left} wrong={t('ui.settings.notSaved')} />
      </div>
    </Screen>
  );
}

export function DeleteScreen() {
  const port = usePort();
  const navigate = useNavigate();
  const form = useId();
  const [sure, setSure] = useState(false);
  const { copy, busy: copying, failed: noCopy } = useCopy();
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
          {notErased && <NotErased />}
          <RefusalNote refusal={refusal} left={left} wrong={t('ui.settings.passwordWrong')} />
        </form>
      ) : (
        <div className={styles.stack}>
          <p>{t('ui.settings.deleteWhat')}</p>
          <p>{t('ui.settings.deleteWhen')}</p>
          <p>{t('ui.settings.deleteExport')}</p>
          <Button disabled={copying} onClick={copy}>
            {t('ui.settings.export')}
          </Button>
          {noCopy && (
            <p role="alert" className={styles.error}>
              {t('ui.settings.exportFailed')}
            </p>
          )}
          {noCopy && askingCopy && (
            <Card title={t('ui.settings.deleteNoCopy')}>
              <Button onClick={copy}>{t('ui.settings.exportAgain')}</Button>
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
