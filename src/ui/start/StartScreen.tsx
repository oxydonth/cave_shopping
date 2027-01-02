// The first start (WP-6): one question per page. Each page saves only what was changed
// on it; where to go on follows from the data, so a reload loses nothing.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { Badge, Button, LinkButton, Row, Rows, Screen, Segments } from '../base/index.ts';
import { FoodSelector, ruleNames } from '../foods/index.ts';
import { clearCooking } from '../recipe/index.ts';
import { personName } from '../model/names.ts';
import { usePort, useSnapshot } from '../port.ts';
import { FreezerForm } from '../settings/FreezerForm.tsx';
import { meFirst } from '../settings/meFirst.ts';
import { Pots } from '../settings/Pots.tsx';
import { RulesForm } from '../settings/RulesForm.tsx';
import { NotSaved, useStore, type Step } from '../settings/save.tsx';
import styles from '../settings/settings.module.css';
import { ShoppingForm } from '../settings/ShoppingForm.tsx';
import { TargetForm } from '../settings/TargetForm.tsx';
import { UpdateFirst, useHeldSync } from '../status/index.ts';
import { People, Waiting, WhoAmI } from './Joining.tsx';
import { clearStart, doneHere, markDone } from './progress.ts';
import { SignIn } from './SignIn.tsx';
import { HOUSEHOLD_STEPS, missing, openStep, stepKey, stepPath, stepsOf, type StartStep } from './steps.ts';

function asked(step: string | undefined, person: string | undefined): StartStep | null {
  if ((step === 'target' || step === 'rules') && person) return { step, person };
  const found = HOUSEHOLD_STEPS.find((s) => s === step);
  return found ? { step: found } : null;
}

export function StartScreen() {
  const port = usePort();
  const navigate = useNavigate();
  const { step, person } = useParams();
  const s = useSnapshot((snapshot) => snapshot);
  const { server } = useHeldSync();
  const { key: visit } = useLocation();
  // The question this visit of `/start` opened with: an answer from the other phone
  // must not change the page under somebody who is typing.
  const [begun, setBegun] = useState<{ visit: string; at: StartStep } | null>(null);

  // Signed in again here: the store hears of it a moment later.
  const [again, setAgain] = useState(false);

  /** On from here: to the week if nothing is left to ask on this phone. */
  const goOn = () => {
    const now = port.getSnapshot();
    // Not all is here yet: this page waits, and goes on by itself.
    if (now.me === null || now.sync.lastSync === null) return;
    void navigate(openStep(now, doneHere()) || doneHere().size ? '/start' : '/week');
  };

  // Nobody uses this phone (any more), also after the other one deleted everything.
  const nobody = s.me === null && s.sync.account !== 'signInAgain';
  useEffect(() => {
    if (nobody) clearCooking();
  }, [nobody]);
  // Whoever signs in next joins a household that is there: this phone's own first start is over.
  const out = s.sync.account === 'out';
  useEffect(() => {
    if (out) clearStart();
  }, [out]);

  if (out && s.sync.server === 'upgrade') return <UpdateFirst />;
  // The server does not know who this is: the rest of the app stays usable, so only if asked for.
  const loading = s.sync.lastSync === null;
  const lost = server === 'noHousehold' && !again && (s.me === null || loading || step === 'sign-in');
  if (s.sync.account !== 'in' || lost)
    return (
      <SignIn
        onDone={() => {
          setAgain(true);
          goOn();
        }}
      />
    );
  // Its parts arrive one after the other: the names may be there long before the weeks are.
  if (loading) return <Waiting />;
  if (s.me === null) {
    if (s.profiles.length === 0) return <People />;
    return <WhoAmI onDone={goOn} />;
  }
  const wanted = asked(step, person);
  const known = wanted && stepsOf(s).some((at) => stepKey(at) === stepKey(wanted));
  const still = begun?.visit === visit && stepsOf(s).some((each) => stepKey(each) === stepKey(begun.at));
  const open = known ? wanted : step === 'ready' ? null : openStep(s, doneHere());
  const at = !step && still ? begun.at : open;
  if (!step && open && !still) setBegun({ visit, at: open });
  if (at) return <StepPage key={stepKey(at)} at={at} />;
  // Nothing was asked on this phone, or there is a week already: nothing to look over either.
  return step === 'ready' || (doneHere().size && s.plans.length === 0) ? (
    <Ready />
  ) : (
    <Navigate key={visit} to="/week" replace />
  );
}

function StepPage({ at }: { at: StartStep }) {
  const port = usePort();
  const navigate = useNavigate();
  const id = useId();
  const { store, failed } = useStore();
  const page = useRef<HTMLDivElement>(null);
  const s = useSnapshot((snapshot) => snapshot);
  const steps = stepsOf(s);
  const index = steps.findIndex((other) => stepKey(other) === stepKey(at));

  // The page changes in place: a screen reader starts at the new question.
  useEffect(() => {
    const heading = page.current?.closest('main')?.querySelector('h1');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus({ preventScroll: true });
  }, []);

  const next = async () => {
    markDone(stepKey(at));
    await navigate(stepPath(openStep(port.getSnapshot(), doneHere(), at)));
  };
  const save = async (step: Step | null) => {
    if (step === null || (await store(step))) await next();
  };
  const form = { id, onSave: (step: Step | null) => void save(step) };

  const mine = 'person' in at && at.person === s.me;
  const name = 'person' in at ? personName(s.profiles, at.person) : '';
  let title: string;
  let body: ReactNode;
  // A form is sent, a page without one is just left.
  let submits = true;
  let label = t('ui.start.next');
  let more: ReactNode = null;
  switch (at.step) {
    case 'target':
      title = mine ? t('ui.start.targetMe', { name }) : t('ui.settings.targetOf', { name });
      body = <TargetForm {...form} person={s.people.find((p) => p.id === at.person)!} />;
      break;
    case 'rules':
      title = t('ui.settings.rulesOf', { name });
      body = <RulesForm {...form} personId={at.person} ask />;
      break;
    case 'foods':
      title = t('ui.start.foods');
      body = <Foods />;
      submits = false;
      break;
    case 'pots':
      title = t('ui.start.pots');
      body = <Pots />;
      submits = false;
      if (s.pots.length === 0) label = t('ui.start.skip');
      break;
    case 'shopping':
      title = t('ui.start.shopping');
      body = <ShoppingForm {...form} ask />;
      break;
    case 'freezer':
      title = t('ui.start.freezer');
      body = <FreezerForm {...form} />;
      break;
    case 'home':
      title = t('ui.start.home');
      body = <p>{t('ui.start.homeText')}</p>;
      submits = false;
      label = t('ui.start.skip');
      more = (
        <LinkButton
          variant="main"
          to="/stock/enter/all"
          state={{ from: 'start' }}
          onClick={() => markDone('home')}
        >
          {t('ui.start.homeEnter')}
        </LinkButton>
      );
      break;
  }

  return (
    <Screen
      title={title}
      back={index > 0 ? stepPath(steps[index - 1]!) : undefined}
      actions={
        <>
          {more}
          <Button
            variant={more ? 'secondary' : 'main'}
            {...(submits ? { type: 'submit', form: id } : { onClick: () => void next() })}
          >
            {label}
          </Button>
        </>
      }
    >
      <div ref={page} className={styles.stack}>
        <p className={styles.small}>{t('ui.start.progress', { step: index + 1, all: steps.length })}</p>
        {body}
        <NotSaved failed={failed} />
      </div>
    </Screen>
  );
}

/** Which foods each person does not want; may be left for later. */
function Foods() {
  const people = useSnapshot(meFirst);
  const [person, setPerson] = useState<Id>(people[0]!.person.id);
  return (
    <>
      <p>{t('ui.start.foodsText')}</p>
      <Segments
        label={t('ui.start.foodsWho')}
        value={person}
        onChange={setPerson}
        options={people.map((p) => ({ value: p.person.id, label: <bdi dir="auto">{p.name}</bdi> }))}
      />
      <FoodSelector key={person} personId={person} />
    </>
  );
}

function Ready() {
  const s = useSnapshot((snapshot) => snapshot);
  const open = missing(s);
  return (
    <Screen
      title={t(open.length ? 'ui.start.notReady' : 'ui.start.ready')}
      actions={
        open.length ? (
          <LinkButton variant="main" to={stepPath(open[0]!)}>
            {t('ui.start.answer')}
          </LinkButton>
        ) : (
          <LinkButton variant="main" to="/week">
            {t(s.plans.length ? 'ui.start.toWeek' : 'ui.start.build')}
          </LinkButton>
        )
      }
    >
      <div className={styles.stack}>
        {open.length > 0 && <p>{t('ui.start.notReadyText')}</p>}
        {open.length === 0 && s.plans.length === 0 && <p>{t('ui.start.readyText')}</p>}
        <Rows label={t('ui.start.rulesCheck')}>
          {meFirst(s).map(({ person, name }) => {
            const answered = s.profiles.some((p) => p.personId === person.id && p.rulesAnswered);
            return (
              <Row
                key={person.id}
                title={t('ui.settings.rulesOf', { name })}
                detail={
                  person.excludedLabels.length
                    ? ruleNames(person.excludedLabels)
                    : answered && t('ui.settings.rulesNoneShort')
                }
                badges={!answered && <Badge tone="warn">{t('ui.settings.unanswered')}</Badge>}
                to={stepPath({ step: 'rules', person: person.id })}
              />
            );
          })}
        </Rows>
        <p className={styles.muted}>{t('ui.start.later')}</p>
      </div>
    </Screen>
  );
}
