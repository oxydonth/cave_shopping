// Password, signing out and deleting everything: the pages that need the home server.
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { t, tn } from '../../i18n/index.ts';
import { Button, hideBar, Screen, showBar } from '../base/index.ts';
import { clearStart } from '../start/progress.ts';
import { START_PATH } from '../paths.ts';
import { usePort, useSnapshot, type Reply } from '../port.ts';
import { SETTINGS_PATH } from './paths.ts';
import { PasswordField, RefusalNote, useRefusal } from './Reply.tsx';
import { saveFile } from './saveFile.ts';
import styles from './settings.module.css';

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
  const [losing, setLosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const { refusal, refuse, left } = useRefusal();

  const signOut = async (discardUnsent: boolean) => {
    setBusy(true);
    const reply = await ask(() => port.signOut({ discardUnsent }));
    setBusy(false);
    if (reply === 'ok') {
      clearStart();
      await navigate(START_PATH);
    } else if (reply === 'unsent') setLosing(true);
    else refuse(reply);
  };

  return (
    <Screen
      title={t('ui.settings.signOut')}
      back={SETTINGS_PATH}
      actions={
        losing ? (
          <Button variant="danger" disabled={busy} onClick={() => void signOut(true)}>
            {t('ui.settings.signOutLose')}
          </Button>
        ) : (
          <Button variant="main" disabled={busy} onClick={() => void signOut(false)}>
            {t('ui.settings.signOut')}
          </Button>
        )
      }
    >
      <div className={styles.stack}>
        <p>{t('ui.settings.signOutText')}</p>
        {losing && (
          <p role="alert" className={styles.error}>
            {unsent > 0 ? tn('ui.settings.signOutUnsent', unsent) : t('ui.settings.signOutUnsentSome')}
          </p>
        )}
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
  const [own, setOwn] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const { refusal, refuse, left, waiting } = useRefusal();

  // "Undo" of an earlier change must not stand beside a step that has none.
  useEffect(hideBar, []);

  const submit = async () => {
    setTried(true);
    if (own === '' || busy || waiting) return;
    setBusy(true);
    const reply = await ask(() => port.deleteAll(own));
    setBusy(false);
    if (reply === 'ok') {
      clearStart();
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
          <Button onClick={() => setSure(true)}>{t('ui.settings.deleteNext')}</Button>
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
          <RefusalNote refusal={refusal} left={left} wrong={t('ui.settings.passwordWrong')} />
        </form>
      ) : (
        <div className={styles.stack}>
          <p>{t('ui.settings.deleteWhat')}</p>
          <p>{t('ui.settings.deleteWhen')}</p>
          <p>{t('ui.settings.deleteExport')}</p>
          <Button onClick={() => void port.exportAll().then(saveFile)}>{t('ui.settings.export')}</Button>
          <p>{t('ui.settings.deleteCopies')}</p>
        </div>
      )}
    </Screen>
  );
}
