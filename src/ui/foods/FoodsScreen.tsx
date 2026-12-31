// Example only (step 2g): search, a person switch and the choice sheet.
import { useState } from 'react';
import { t } from '../../i18n/index.ts';
import { Field, ProductName, Row, Rows, Screen, Segments } from '../base/index.ts';
import { useSnapshot } from '../port.ts';
import { FoodChoiceSheet } from './DontWant.tsx';

export function FoodsScreen() {
  const me = useSnapshot((s) => s.me);
  const profiles = useSnapshot((s) => s.profiles);
  const ingredients = useSnapshot((s) => [...s.ingredients.values()].filter((i) => !i.versionOf));
  const [person, setPerson] = useState(me ?? profiles[0]?.personId ?? '');
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const word = search.trim().toLowerCase();
  const found = ingredients.filter((i) => `${i.name.en} ${i.name.de}`.toLowerCase().includes(word));

  return (
    <Screen
      title={t('ui.foods.title')}
      back="/settings"
      actions={
        <Segments
          label={t('ui.foods.person')}
          hideLabel
          value={person}
          onChange={setPerson}
          options={profiles.map((p) => ({ value: p.personId, label: p.displayName }))}
        />
      }
    >
      <Field label={t('ui.foods.search')} type="search" value={search} onChange={setSearch} />
      <Rows>
        {found.map((i) => (
          <Row key={i.id} title={<ProductName ingredient={i} translate />} onClick={() => setChosen(i.id)} />
        ))}
      </Rows>
      <FoodChoiceSheet personId={person} ingredientId={chosen} onClose={() => setChosen(null)} />
    </Screen>
  );
}
