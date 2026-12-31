// One page per topic of the household.
import { useId, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { t } from '../../i18n/index.ts';
import { Button, Screen, StateView } from '../base/index.ts';
import { FreezerForm } from './FreezerForm.tsx';
import { SETTINGS_PATH } from './paths.ts';
import { Pots } from './Pots.tsx';
import { NotSaved, ThisWeek, useSave, type Step } from './save.tsx';
import styles from './settings.module.css';
import { ShoppingForm } from './ShoppingForm.tsx';
import { TimesForm } from './TimesForm.tsx';

export function HouseholdScreen() {
  const { topic = '' } = useParams();
  return <Topic key={topic} topic={topic} />;
}

function Topic({ topic }: { topic: string }) {
  const id = useId();
  const navigate = useNavigate();
  const { save, failed } = useSave();
  const leave = async (step: Step | null) => {
    if (step === null || (await save(step, { planning: true }))) await navigate(SETTINGS_PATH);
  };

  let title = t('ui.settings');
  let body: ReactNode = <StateView text={t('ui.settings.unknown')} />;
  let withButton = false;
  switch (topic) {
    case 'pots':
      title = t('ui.settings.pots');
      body = <Pots />;
      break;
    case 'shopping':
      title = t('ui.settings.shopping');
      body = <ShoppingForm id={id} onSave={(step) => void leave(step)} />;
      withButton = true;
      break;
    case 'freezer':
      title = t('ui.settings.freezer');
      body = <FreezerForm id={id} exact onSave={(step) => void leave(step)} />;
      withButton = true;
      break;
    case 'times':
      title = t('ui.settings.times');
      body = <TimesForm onSave={(step) => void save(step, { planning: true })} />;
      break;
  }
  return (
    <Screen
      title={title}
      back={SETTINGS_PATH}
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
