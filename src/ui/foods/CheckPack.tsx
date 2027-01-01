// "Check the pack: no lactose (Parmesan)", on the dish and when cooking.
import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import { useSnapshot } from '../port.ts';
import styles from './foods.module.css';

export function CheckPack({ foods }: { foods: readonly Id[] }) {
  const ingredients = useSnapshot((s) => s.ingredients);
  if (foods.length === 0) return null;
  const names = foods.map((id) => ingredients.get(id)?.name[getLang() === 'de' ? 'de' : 'en'] ?? id);
  return <p className={styles.checkPack}>{t('ui.foods.checkPack', { what: names.join(', ') })}</p>;
}
