import { t } from '../../i18n/index.ts';
import { Button, Card } from '../base/index.ts';

export function SwappedNotice({ onRead }: { onRead: () => void }) {
  return (
    <Card title={t('ui.recipe.swapped')}>
      <p role="alert">{t('ui.recipe.swappedText')}</p>
      <Button onClick={onRead}>{t('ui.recipe.understood')}</Button>
    </Card>
  );
}
