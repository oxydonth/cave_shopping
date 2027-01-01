// The first page on a phone: name and password, checked by the home server.
import { useId, useState } from 'react';
import { t } from '../../i18n/index.ts';
import { getLang, setLang } from '../../i18n/lang.ts';
import { Button, Card, Field, Screen, Segments } from '../base/index.ts';
import { usePort, useSnapshot, type SignInReply } from '../port.ts';
import { LANGUAGES } from '../settings/languages.tsx';
import { PasswordField, RefusalNote, useRefusal } from '../settings/Reply.tsx';
import styles from '../settings/settings.module.css';

export function SignIn({ onDone }: { onDone: () => void }) {
  const port = usePort();
  const again = useSnapshot(({ sync }) => sync.account !== 'out');
  const server = useSnapshot(({ sync }) => sync.server);
  const form = useId();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { refusal, refuse, left, waiting } = useRefusal();

  const signIn = async (confirm?: true) => {
    setTried(true);
    if (name.trim() === '' || password === '' || busy || waiting) return;
    setBusy(true);
    let reply: SignInReply;
    try {
      reply = await port.signIn(name.trim(), password, confirm);
    } catch {
      reply = 'offline';
    }
    setBusy(false);
    setConfirming(reply === 'confirmPhone');
    refuse(reply === 'ok' || reply === 'confirmPhone' ? null : reply);
    if (reply === 'ok') onDone();
  };

  return (
    <Screen
      title={again ? t('ui.start.signInAgain') : t('ui.start.title')}
      actions={
        confirming ? (
          <>
            <Button variant="main" disabled={busy} onClick={() => void signIn(true)}>
              {t('ui.start.phoneYes')}
            </Button>
            <Button onClick={() => setConfirming(false)}>{t('ui.start.phoneNo')}</Button>
          </>
        ) : (
          <Button variant="main" type="submit" form={form} disabled={busy || waiting}>
            {t('ui.start.signIn')}
          </Button>
        )
      }
    >
      {confirming ? (
        <Card title={t('ui.start.phone')}>
          <p>{t('ui.start.phoneText', { name: name.trim() })}</p>
        </Card>
      ) : (
        <form
          id={form}
          noValidate
          className={styles.stack}
          onSubmit={(event) => {
            event.preventDefault();
            void signIn();
          }}
        >
          <Segments
            label={t('ui.settings.language')}
            hideLabel
            value={getLang() === 'de' ? 'de' : 'en'}
            onChange={setLang}
            options={LANGUAGES}
          />
          <p>{t(again ? 'ui.start.signInAgainText' : 'ui.start.signInText')}</p>
          {(server === 'offline' || server === 'unreachable') && (
            <p role="status" className={styles.notice}>
              {t(
                server === 'offline' && !navigator.onLine
                  ? 'ui.start.signInOffline'
                  : 'ui.start.signInUnreachable',
              )}
            </p>
          )}
          <Field
            label={t('ui.start.name')}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={name}
            onChange={setName}
            error={tried && name.trim() === '' ? t('ui.settings.nameMissing') : undefined}
          />
          <PasswordField
            label={t('ui.settings.password')}
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
            error={tried && password === '' ? t('ui.settings.passwordMissing') : undefined}
          />
          <RefusalNote refusal={refusal} left={left} wrong={t('ui.start.wrong')} />
        </form>
      )}
    </Screen>
  );
}
