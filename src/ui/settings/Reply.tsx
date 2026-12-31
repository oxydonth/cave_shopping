// What the home server answers to a password, in words; a pause counts down.
import { useEffect, useState } from 'react';
import { t } from '../../i18n/index.ts';
import { Button, Field } from '../base/index.ts';
import type { Reply, SignInReply } from '../port.ts';
import styles from './settings.module.css';

type Refusal = Exclude<Reply | SignInReply, 'ok' | 'unsent' | 'confirmPhone'> | 'tooShort';

/** What is wrong with a password to be set, counted as the server does. */
export function newPasswordError(text: string): string | undefined {
  if (text === '') return t('ui.settings.passwordMissing');
  const { length } = [...text.normalize('NFKC')];
  if (length < 12) return t('ui.settings.passwordShort');
  return length > 200 ? t('ui.settings.passwordLong') : undefined;
}

/** A call that needs the server; `null` while nothing was refused. */
export function useRefusal() {
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(0);
  const waiting = until > now;

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [waiting]);

  const refuse = (reply: Refusal | null) => {
    setRefusal(reply);
    if (reply !== null && typeof reply === 'object') {
      setNow(Date.now());
      setUntil(Date.now() + reply.waitSeconds * 1000);
    }
  };
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return { refusal: typeof refusal === 'object' && !waiting ? null : refusal, refuse, left, waiting };
}

export function RefusalNote({
  refusal,
  left,
  wrong,
}: {
  refusal: Refusal | null;
  left: number;
  /** The sentence for "wrong". */
  wrong: string;
}) {
  if (refusal === null) return null;
  if (typeof refusal === 'object') {
    const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    return (
      <>
        <p role="alert" className={styles.error}>
          {t('ui.settings.wait')}
        </p>
        {/* Outside the alert, or it would be read out every second. */}
        <p>{t('ui.settings.waitLeft', { time })}</p>
      </>
    );
  }
  const texts = {
    wrong,
    tooShort: t('ui.settings.passwordShort'),
    offline: t('ui.settings.needsServer'),
    otherPhone: t('ui.settings.otherPhone'),
  };
  return (
    <p role="alert" className={styles.error}>
      {texts[refusal]}
    </p>
  );
}

export function PasswordField({
  label,
  hint,
  error,
  value,
  onChange,
  autoComplete,
}: {
  label: string;
  hint?: string;
  error?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
}) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      type={shown ? 'text' : 'password'}
      autoComplete={autoComplete}
      autoCapitalize="none"
      spellCheck={false}
      value={value}
      onChange={onChange}
    >
      <Button variant="quiet" aria-pressed={shown} onClick={() => setShown(!shown)}>
        {t('ui.settings.showPassword')}
      </Button>
    </Field>
  );
}
