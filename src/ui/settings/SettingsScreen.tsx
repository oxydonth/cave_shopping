// Example only (step 2a): one setting saved as one undoable step, and the panels of other packages.
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { attribution } from '../../data/ingredients/attribution.ts';
import { t } from '../../i18n/index.ts';
import { Row, Rows, Screen, Segments, showBar } from '../base/index.ts';
import { FOODS_PATH } from '../paths.ts';
import { newId, usePort, useSnapshot } from '../port.ts';

export function SettingsScreen() {
  const port = usePort();
  const freezerGrams = useSnapshot((s) => s.settings.freezerGrams);

  const save = async (grams: number) => {
    const opId = newId();
    await port.dispatch({ opId, kind: 'saveSettings', patch: { freezerGrams: grams } });
    showBar({ message: t('ui.settings.saved'), undo: opId });
  };

  return (
    <Screen title={t('ui.settings')}>
      <Segments
        label={t('ui.settings.freezer')}
        value={String(freezerGrams)}
        onChange={(value) => void save(Number(value))}
        options={[
          { value: '0', label: t('ui.settings.freezerNone') },
          { value: '1500', label: t('ui.settings.freezerSmall') },
          { value: '3000', label: t('ui.settings.freezerNormal') },
        ]}
      />
      <Rows>
        <Row title={t('ui.settings.foods')} to={FOODS_PATH} />
      </Rows>
      <SlotPanels place="SettingsSection" props={{}} />
      {/* The licence of the food values wants its source named. */}
      <p>{attribution}</p>
    </Screen>
  );
}
