// The settings of one person: a list, and one page per topic.
import { useId, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { Person } from '../../domain/types.ts';
import { formatKcal, formatPercent, formatWeight } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { setLang, useLang } from '../../i18n/lang.ts';
import { Badge, Button, Field, LinkButton, Row, Rows, Screen, Segments, StateView } from '../base/index.ts';
import { ruleNames } from '../foods/index.ts';
import { personName } from '../model/names.ts';
import { plannedKcal, SLOTS } from '../model/logic.ts';
import { USUAL_SLOTS } from '../model/usual.ts';
import { FOODS_PATH } from '../paths.ts';
import { useSnapshot } from '../port.ts';
import { ExtrasForm } from './ExtrasForm.tsx';
import { HiddenDishes } from './HiddenDishes.tsx';
import { LANGUAGES } from './languages.tsx';
import { personPath, SETTINGS_PATH } from './paths.ts';
import { percentShares } from './people.ts';
import { RulesForm } from './RulesForm.tsx';
import { NotSaved, ThisWeek, useSave, type Step } from './save.tsx';
import styles from './settings.module.css';
import { SharesForm } from './SharesForm.tsx';
import { TargetForm } from './TargetForm.tsx';
import { UsualForm } from './UsualForm.tsx';

function usePerson() {
  const { id = '' } = useParams();
  const person = useSnapshot((s) => s.people.find((p) => p.id === id));
  const name = useSnapshot((s) => personName(s.profiles, id));
  return { person, name };
}

const Unknown = () => (
  <Screen title={t('ui.settings')} back={SETTINGS_PATH}>
    <StateView text={t('ui.settings.unknown')} />
  </Screen>
);

export function PersonScreen() {
  const { person, name } = usePerson();
  return person ? <PersonList person={person} name={name} /> : <Unknown />;
}

function PersonList({ person, name }: { person: Person; name: string }) {
  const me = useSnapshot((s) => s.me);
  const answered = useSnapshot((s) => s.profiles.find((p) => p.personId === person.id)?.rulesAnswered);
  const lang = useLang();
  const { save, failed } = useSave();
  const to = (topic: Parameters<typeof personPath>[1]) => personPath(person.id, topic);
  const shares = percentShares(person);
  const usual = USUAL_SLOTS.filter((slot) => person.usual[slot]);

  const language = async (next: 'en' | 'de') => {
    const stored = await save({ kind: 'saveProfile', id: person.id, patch: { language: next } });
    if (stored) setLang(next);
  };

  return (
    <Screen title={<bdi dir="auto">{name}</bdi>} back={SETTINGS_PATH}>
      <Rows>
        <Row
          title={t('ui.settings.rules')}
          detail={
            person.excludedLabels.length ? ruleNames(person.excludedLabels) : t('ui.settings.rulesNoneShort')
          }
          badges={!answered && <Badge tone="warn">{t('ui.settings.unanswered')}</Badge>}
          to={to('rules')}
        />
        <Row
          title={t('ui.settings.foods')}
          detail={
            person.avoids.length
              ? tn('ui.settings.foodsChosen', person.avoids.length)
              : t('ui.settings.foodsNone')
          }
          to={FOODS_PATH}
        />
        <Row
          title={t('ui.settings.target')}
          detail={
            person.dailyKcal > 0
              ? `${formatKcal(person.dailyKcal)} · ${t('ui.settings.proteinShort', { grams: formatWeight(person.proteinMinG) })}`
              : undefined
          }
          badges={!(person.dailyKcal > 0) && <Badge tone="warn">{t('ui.settings.unanswered')}</Badge>}
          to={to('target')}
        />
        <Row
          title={t('ui.settings.extras')}
          detail={t('ui.settings.extrasShort', {
            kcal: formatKcal(person.bufferKcal),
            aim: formatKcal(Math.max(0, plannedKcal(person))),
          })}
          to={to('extras')}
        />
        <Row
          title={t('ui.settings.shares')}
          detail={SLOTS.map(
            (slot) => `${t(`ui.settings.slot.${slot}`)} ${formatPercent(shares[slot] / 100)}`,
          ).join(' · ')}
          to={to('shares')}
        />
        <Row
          title={t('ui.settings.usual')}
          detail={
            usual.length
              ? usual.map((slot) => t(`ui.settings.slot.${slot}`)).join(', ')
              : t('ui.settings.usualNone')
          }
          to={to('usual')}
        />
        <Row
          title={t('ui.settings.hidden')}
          detail={tn('ui.settings.hiddenCount', person.excludedRecipes.length)}
          to={to('hidden')}
        />
        <Row title={t('ui.settings.name')} detail={<bdi dir="auto">{name}</bdi>} to={to('name')} />
      </Rows>
      {/* Only one's own: it changes the language of this phone. */}
      {person.id === me && (
        <Segments
          label={t('ui.settings.language')}
          value={lang === 'de' ? 'de' : 'en'}
          onChange={(next) => void language(next)}
          options={LANGUAGES}
        />
      )}
      <NotSaved failed={failed} />
      <ThisWeek />
    </Screen>
  );
}

function NameForm({ id, person, name, onSave }: FormProps & { name: string }) {
  const [draft, setDraft] = useState<string>();
  const [tried, setTried] = useState(false);
  const next = (draft ?? name).trim();
  return (
    <form
      id={id}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (next === '') return;
        onSave(next === name ? null : { kind: 'saveProfile', id: person.id, patch: { displayName: next } });
      }}
    >
      <Field
        label={t('ui.settings.name')}
        hint={t('ui.settings.nameHint')}
        value={draft ?? name}
        onChange={setDraft}
        autoComplete="off"
        dir="auto"
        maxLength={40}
        error={tried && next === '' ? t('ui.settings.nameMissing') : undefined}
      />
    </form>
  );
}

interface FormProps {
  id: string;
  person: Person;
  onSave: (step: Step | null) => void;
}

export function PersonTopicScreen() {
  const { topic = '' } = useParams();
  const { person, name } = usePerson();
  if (!person) return <Unknown />;
  return <Topic key={`${person.id}/${topic}`} topic={topic} person={person} name={name} />;
}

function Topic({ topic, person, name }: { topic: string; person: Person; name: string }) {
  const id = useId();
  const navigate = useNavigate();
  const { save, announce, failed } = useSave();
  const answered = useSnapshot(
    (s) => s.profiles.find((p) => p.personId === person.id)?.rulesAnswered ?? false,
  );
  const back = personPath(person.id);

  /** Saves and goes back, where the bar offers Undo. */
  const saveAndLeave = (planning: boolean) => async (step: Step | null) => {
    if (step === null || (await save(step, { planning }))) await navigate(back);
  };
  const form = (planning = true): FormProps => ({
    id,
    person,
    onSave: (step) => void saveAndLeave(planning)(step),
  });

  let title: string;
  let body: ReactNode;
  let withButton = true;
  switch (topic) {
    case 'name':
      title = t('ui.settings.name');
      body = <NameForm {...form(false)} name={name} />;
      break;
    case 'target':
      title = t('ui.settings.targetOf', { name });
      body = <TargetForm {...form()} />;
      break;
    case 'shares':
      title = t('ui.settings.sharesOf', { name });
      body = <SharesForm {...form()} />;
      break;
    case 'extras':
      title = t('ui.settings.extrasOf', { name });
      body = <ExtrasForm {...form()} />;
      break;
    case 'rules':
      withButton = !answered;
      title = t('ui.settings.rulesOf', { name });
      body = (
        <RulesForm
          id={id}
          personId={person.id}
          ask={!answered}
          onSave={(step) => void saveAndLeave(true)(step)}
          onTicked={(opId) => announce(opId, { planning: true })}
          link={<LinkButton to={FOODS_PATH}>{t('ui.settings.toFoods')}</LinkButton>}
        />
      );
      break;
    case 'usual':
      withButton = false;
      title = t('ui.settings.usual');
      body = <UsualForm person={person} name={name} />;
      break;
    case 'hidden':
      withButton = false;
      title = t('ui.settings.hidden');
      body = <HiddenDishes person={person} onSave={(step) => void save(step)} />;
      break;
    default:
      return <Unknown />;
  }
  return (
    <Screen
      title={title}
      back={back}
      actions={
        withButton && (
          <Button variant="main" type="submit" form={id}>
            {t('ui.settings.save')}
          </Button>
        )
      }
    >
      <div className={styles.stack}>
        {body}
        <NotSaved failed={failed} />
      </div>
      <ThisWeek />
    </Screen>
  );
}
