// Between signing in and the questions: the first sync, the two names, "I am…".
import { useEffect, useId, useRef, useState } from 'react';
import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import { rowId } from '../../sync/index.ts';
import { Button, Field, LinkButton, Screen, Segments, StateView } from '../base/index.ts';
import { usePort, useSnapshot } from '../port.ts';
import { accountPath } from '../settings/paths.ts';
import { NotSaved, useStore } from '../settings/save.tsx';
import styles from '../settings/settings.module.css';
import { StateCard, statesOf, useHeldSync } from '../status/index.ts';
import { clearStart, markDone } from './progress.ts';

/** After this long without all of it, the wait is explained. */
export const SLOW_MS = 10_000;
/** A tap shows for at least this long, also where the try fails at once. */
export const SEEN_MS = 1_000;

/** Nothing is asked before everything has arrived, or this phone would ask again what the other answered. */
export function Waiting() {
  const port = usePort();
  const [slow, setSlow] = useState(false);
  /** Counted up when the connection returns: the time starts over. */
  const [returns, setReturns] = useState(0);
  /** "Try again" was tapped: until that try ends, at most the usual time, another tap does nothing. */
  const [trying, setTrying] = useState(false);
  /** Of several tries only the last one may end the busy state. */
  const taps = useRef(0);
  useEffect(() => {
    const late = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(late);
  }, [returns]);
  useEffect(() => {
    if (!trying) return;
    const over = setTimeout(() => setTrying(false), SLOW_MS);
    return () => clearTimeout(over);
  }, [trying]);
  useEffect(() => {
    const back = () => {
      setSlow(false);
      setTrying(false);
      setReturns((n) => n + 1);
    };
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, []);
  // Looks busy without changing its words or its size, so nothing moves under the finger.
  const again = (
    <Button
      aria-disabled={trying}
      aria-busy={trying}
      className={trying ? styles.trying : undefined}
      onClick={() => {
        if (trying) return;
        setTrying(true);
        const tap = ++taps.current;
        const seen = new Promise((done) => setTimeout(done, SEEN_MS));
        void Promise.allSettled([port.retry(), seen]).then(() => taps.current === tap && setTrying(false));
      }}
    >
      {t('ui.common.again')}
    </Button>
  );
  const sync = useHeldSync();
  const { server } = sync;
  const cut = server === 'offline' || server === 'unreachable';
  // What does not pass by itself.
  const stop = statesOf({ sync }).find((id) => id === server && !cut && id !== 'restored');
  return (
    <Screen
      title={t(stop ? 'ui.status' : 'ui.start.waiting')}
      actions={
        <LinkButton variant="quiet" to={accountPath('sign-out')}>
          {t('ui.settings.signOut')}
        </LinkButton>
      }
    >
      {stop ? (
        <StateCard id={stop} />
      ) : cut ? (
        <StateView
          // "No internet" only where the phone says so too: no event need tell of its return.
          text={t(
            server === 'offline' && !navigator.onLine ? 'ui.start.waitOffline' : 'ui.start.waitUnreachable',
          )}
          action={again}
        />
      ) : (
        <>
          <p role="status">{t(slow ? 'ui.start.waitSlow' : 'ui.start.waitingText')}</p>
          {slow && again}
          <StateView loading />
        </>
      )}
    </Screen>
  );
}

export function People() {
  const { store, failed } = useStore();
  const form = useId();
  // A household without people starts from the beginning.
  useEffect(clearStart, []);
  const [names, setNames] = useState(['', '']);
  const [tried, setTried] = useState(false);
  const clean = names.map((n) => n.trim());
  const alike = clean[0] !== '' && clean[0]!.toLowerCase() === clean[1]!.toLowerCase();

  const save = async () => {
    setTried(true);
    if (clean.includes('') || alike) return;
    const stored = await store({
      kind: 'rows',
      puts: clean.map((displayName, index) => {
        const fixed = { position: index + 1 };
        // Derived from the position: two phones doing this make the same two people.
        return {
          table: 'people',
          id: rowId('people', fixed),
          patch: { ...fixed, displayName, language: getLang() },
        };
      }),
    });
    if (stored) markDone('people');
  };

  return (
    <Screen
      title={t('ui.start.people')}
      actions={
        <Button variant="main" type="submit" form={form}>
          {t('ui.start.next')}
        </Button>
      }
    >
      <form
        id={form}
        noValidate
        className={styles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className={styles.notice}>{t('ui.start.otherPhone')}</p>
        {names.map((name, index) => (
          <Field
            key={index}
            label={t(index === 0 ? 'ui.start.firstName' : 'ui.start.secondName')}
            value={name}
            onChange={(next) => setNames(names.map((n, i) => (i === index ? next : n)))}
            autoComplete="off"
            dir="auto"
            maxLength={40}
            error={
              !tried
                ? undefined
                : clean[index] === ''
                  ? t('ui.settings.nameMissing')
                  : alike && index === 1
                    ? t('ui.start.sameName')
                    : undefined
            }
          />
        ))}
        <p className={styles.muted}>{t('ui.start.namesText')}</p>
        <NotSaved failed={failed} />
      </form>
    </Screen>
  );
}

export function WhoAmI({ onDone }: { onDone: () => void }) {
  const port = usePort();
  const profiles = useSnapshot((s) => s.profiles);
  const server = useSnapshot((s) => s.sync.server);
  const { store } = useStore();
  const [chosen, setChosen] = useState<Id | null>(null);
  const [refused, setRefused] = useState<{ id: Id; why: 'taken' | 'offline' } | null>(null);
  const [busy, setBusy] = useState(false);
  const name = profiles.find((p) => p.personId === chosen)?.displayName ?? '';
  const refusedName = profiles.find((p) => p.personId === refused?.id)?.displayName ?? '';

  const claim = async (id: Id) => {
    setBusy(true);
    let done = false;
    let cut = server === 'offline' || server === 'unreachable';
    try {
      done = await port.claimPerson(id);
    } catch {
      cut = true;
    }
    setBusy(false);
    if (!done) return setRefused({ id, why: cut ? 'offline' : 'taken' });
    // The language this person has just been reading.
    const language = getLang();
    if (profiles.find((p) => p.personId === id)?.language !== language) {
      await store({ kind: 'saveProfile', id, patch: { language } });
    }
    onDone();
  };

  return (
    <Screen
      title={t('ui.start.who')}
      actions={
        <Button variant="main" disabled={!chosen || busy} onClick={() => void claim(chosen!)}>
          {chosen ? t('ui.start.whoNext', { name }) : t('ui.start.whoChoose')}
        </Button>
      }
    >
      <div className={styles.stack}>
        <p>{t('ui.start.whoText')}</p>
        <Segments
          label={t('ui.start.who')}
          hideLabel
          value={chosen}
          onChange={setChosen}
          options={profiles.map((p) => ({
            value: p.personId,
            label: <bdi dir="auto">{p.displayName}</bdi>,
          }))}
        />
        {refused && (
          <p role="alert" className={styles.error}>
            {refused.why === 'taken'
              ? t('ui.start.taken', { name: refusedName })
              : t('ui.settings.needsServer')}
          </p>
        )}
      </div>
    </Screen>
  );
}
