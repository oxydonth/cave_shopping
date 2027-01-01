// "Parmesan: check what the pack says about lactose", on the dish and when cooking. One line for each
// food, so that the words stay true for one pack.
import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import { useSnapshot } from '../port.ts';
import styles from './foods.module.css';

export function CheckPack({ foods }: { foods: readonly Id[] }) {
  const ingredients = useSnapshot((s) => s.ingredients);
  return foods.map((id) => (
    <p key={id} className={styles.checkPack}>
      {t('ui.foods.checkPack', { what: ingredients.get(id)?.name[getLang() === 'de' ? 'de' : 'en'] ?? id })}
    </p>
  ));
}
