// Example only (step 2a): a port method that answers, and leaving for another page.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { t } from '../../i18n/index.ts';
import { Row, Rows, Screen } from '../base/index.ts';
import { usePort, useSnapshot } from '../port.ts';

export function StartScreen() {
  const port = usePort();
  const navigate = useNavigate();
  const profiles = useSnapshot((s) => s.profiles);
  const [taken, setTaken] = useState(false);

  const claim = async (id: string) => {
    if (await port.claimPerson(id)) await navigate('/week');
    else setTaken(true);
  };

  return (
    <Screen title={t('ui.start.title')}>
      <h2>{t('ui.start.who')}</h2>
      <Rows>
        {profiles.map((p) => (
          <Row key={p.personId} title={p.displayName} onClick={() => void claim(p.personId)} />
        ))}
      </Rows>
      {taken && <p role="alert">{t('ui.start.taken')}</p>}
    </Screen>
  );
}
