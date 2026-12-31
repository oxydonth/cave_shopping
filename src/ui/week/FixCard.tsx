// "2 meals need a new dish": what a sync of two changed weeks can leave behind (WP-6, "After a
// sync that merged two edits"). The same card on the week, the list and "How things stand".
import { useEffect, useRef, useState } from 'react';
import type { Id } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { Button, Card, Row, Rows } from '../base/index.ts';
import type { Gap } from '../model/fixWeek.ts';
import { personName } from '../model/names.ts';
import { swapPath } from '../paths.ts';
import { preparePlanner } from '../planner/client.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { AnswerFirst, openQuestion, rulesOpen } from '../start/index.ts';
import { fix } from './fix.ts';
import { inSentence } from './names.ts';
import { TargetFirst, withoutTarget } from './TargetFirst.tsx';
import styles from './week.module.css';

interface Hooks {
  /** It works on the newest data: a page that holds some back shows it. */
  onStart?: (() => void) | undefined;
  onDone?: (() => void) | undefined;
}

/** Fills the meals of a plan that have no dish, or none that fits. */
export function FixButton({ planId, onStart, onDone }: Hooks & { planId: Id }) {
  const port = usePort();
  const today = useToday();
  const [state, setState] = useState<'open' | 'busy' | 'none' | 'failed'>('open');
  // As before "Build": without both answers nobody knows what fits.
  const unset = useSnapshot((s) => (rulesOpen(s) ? null : withoutTarget(s)));
  const asking = useSnapshot(openQuestion) !== null;
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  useEffect(preparePlanner, []);

  const start = async () => {
    const controller = new AbortController();
    running.current = controller;
    onStart?.();
    setState('busy');
    try {
      const reply = await fix(port, planId, today, controller.signal);
      if (controller.signal.aborted) return;
      setState(reply === 'notSaved' ? 'open' : 'none');
      onDone?.();
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error(error);
      setState('failed');
    }
  };

  if (unset) return <TargetFirst person={unset} />;
  if (asking) return <AnswerFirst />;
  return (
    <>
      <Button disabled={state === 'busy'} onClick={() => void start()}>
        {t(state === 'busy' ? 'ui.week.fixing' : 'ui.week.fix')}
      </Button>
      {/* Only seen while something is left: with the last gap the card goes. */}
      <p role="status">
        {state === 'none' && t('ui.week.gapsNone')}
        {state === 'failed' && t('ui.week.buildFailed')}
      </p>
    </>
  );
}

function GapRow({ gap: { key, date, slot, people, guests } }: { gap: Gap }) {
  const s = useSnapshot((snapshot) => snapshot);
  const who = [
    ...(people.length < s.people.length ? people.map((id) => personName(s.profiles, id)) : []),
    ...(guests > 0 ? [tn('ui.week.guests', guests)] : []),
  ];
  return (
    <Row
      title={t('ui.week.mealWhen', {
        day: formatDate(date, 'weekday'),
        slot: inSentence(t(`ui.week.${slot}`)),
      })}
      detail={
        <>
          {who.length > 0 && <span className={styles.line}>{who.join(' · ')}</span>}
          {key && <span className={styles.line}>{t('ui.week.choose')}</span>}
        </>
      }
      {...(key && { to: swapPath({ mealKey: key }) })}
    />
  );
}

/** One card for each plan with gaps. */
export function FixCards({ gaps, ...hooks }: Hooks & { gaps: readonly Gap[] }) {
  return [...new Set(gaps.map((gap) => gap.planId))].map((planId) => {
    const own = gaps.filter((gap) => gap.planId === planId);
    return (
      <Card key={planId} title={tn('ui.week.gaps', own.length)}>
        <p>{t('ui.week.gapsText')}</p>
        <FixButton planId={planId} {...hooks} />
        <Rows>
          {own.map((gap) => (
            <GapRow key={`${gap.date}|${gap.slot}`} gap={gap} />
          ))}
        </Rows>
      </Card>
    );
  });
}
